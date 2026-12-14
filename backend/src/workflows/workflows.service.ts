import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { ConnectionsService } from '../connections/connections.service.js';
import type { WorkflowDefinition } from '../engine/definition.js';
import { executeWorkflow } from '../engine/engine.js';
import { withDefaults } from '../engine/params.js';
import { validateDefinition } from '../engine/validate.js';
import type { NodeContext, NodeType, Values } from '../nodes/node.js';
import { NodeRegistry } from '../nodes/registry.js';
import { WorkflowRun } from './workflow-run.entity.js';
import { Workflow } from './workflow.entity.js';
import type {
  SaveWorkflowDto,
  UpdateWorkflowDto,
} from './workflows.schemas.js';

const HTTP_TIMEOUT_MS = 10_000;
/** Workflows executed at the same time by the scheduler. */
const CONCURRENCY = 10;
/**
 * An event missed by less than this (server down, GitHub unreachable) is still
 * found by the next poll. Older ones are not: nothing replays a whole history.
 */
const CATCH_UP_MS = 3_600_000;

@Injectable()
export class WorkflowsService {
  private readonly logger = new Logger(WorkflowsService.name);
  private readonly retentionDays: number;
  /** Last problem logged per workflow: a persistent one is logged once, not at every tick. */
  private readonly problems = new Map<string, string>();

  constructor(
    @InjectRepository(Workflow)
    private readonly workflows: Repository<Workflow>,
    @InjectRepository(WorkflowRun)
    private readonly runs: Repository<WorkflowRun>,
    private readonly registry: NodeRegistry,
    private readonly connections: ConnectionsService,
    private readonly config: ConfigService,
  ) {
    this.retentionDays = Number(config.get('RUN_RETENTION_DAYS') || 30);
    if (!(this.retentionDays > 0)) {
      throw new Error('RUN_RETENTION_DAYS must be a positive number');
    }
  }

  create(userId: string, dto: SaveWorkflowDto) {
    return this.workflows.save(
      this.workflows.create({ ...this.toColumns(dto), userId }),
    );
  }

  async update(userId: string, id: string, changes: UpdateWorkflowDto) {
    const workflow = await this.findOne(userId, id);
    // The result is validated as a whole: a new trigger must still fit the steps
    const columns = this.toColumns({
      name: changes.name ?? workflow.name,
      enabled: changes.enabled ?? workflow.enabled,
      trigger: changes.trigger ?? { ...workflow.definition.trigger },
      steps: changes.steps ?? workflow.definition.steps,
    });
    return this.workflows.save(Object.assign(workflow, columns));
  }

  findAll(userId: string) {
    return this.workflows.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
  }

  async findOne(userId: string, id: string) {
    const workflow = await this.workflows.findOneBy({ id, userId });
    if (!workflow)
      throw new NotFoundException(
        `No workflow ${id} on your account: check the id with GET /workflows`,
      );
    return workflow;
  }

  async remove(userId: string, id: string) {
    await this.workflows.remove(await this.findOne(userId, id));
  }

  async findRuns(userId: string, id: string) {
    await this.findOne(userId, id);
    return this.runs.find({
      where: { workflowId: id },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  /** Run on request, on the latest real event of the action (a sample). */
  async runNow(userId: string, id: string) {
    const workflow = await this.findOne(userId, id);
    if (!workflow.enabled) {
      throw new ConflictException(
        `Workflow "${workflow.name}" is disabled: enable it with PATCH /workflows/${id} {"enabled":true}`,
      );
    }
    const { type, params } = workflow.definition.trigger;
    return (await this.run(workflow, `manual:${randomUUID()}`, async () => {
      const action = this.registry.get(type);
      if (action?.kind !== 'action')
        throw new Error(`Unknown action "${type}"`);
      return action.sample(
        withDefaults(action, params),
        await this.contextFor(workflow.userId, action),
      );
    }))!;
  }

  /** Starts every user's workflows whose action has a new event. */
  async runDue(now: Date) {
    const enabled = await this.workflows.findBy({ enabled: true });
    for (let i = 0; i < enabled.length; i += CONCURRENCY) {
      await Promise.all(
        enabled.slice(i, i + CONCURRENCY).map((w) => this.runIfDue(w, now)),
      );
    }
  }

  async purgeOldRuns(now = new Date()) {
    const limit = new Date(now.getTime() - this.retentionDays * 86_400_000);
    await this.runs.delete({ createdAt: LessThan(limit) });
  }

  /** Never throws: one broken workflow must not stop the others. */
  private async runIfDue(workflow: Workflow, now: Date) {
    try {
      const { type, params } = workflow.definition.trigger;
      const action = this.registry.get(type);
      if (action?.kind !== 'action') return;

      // Never before the last save: a new workflow ignores what already happened
      const since = new Date(
        Math.max(workflow.updatedAt.getTime(), now.getTime() - CATCH_UP_MS),
      );
      const events = await action.poll(
        withDefaults(action, params),
        await this.contextFor(workflow.userId, action),
        since,
      );
      for (const event of events) {
        await this.run(workflow, event.id, async () => event.outputs);
      }
      this.problems.delete(workflow.id);
    } catch (error) {
      const message = (error as Error).message;
      if (this.problems.get(workflow.id) === message) return;
      this.problems.set(workflow.id, message);
      this.logger.error(`Workflow ${workflow.id}: ${message}`);
    }
  }

  /** Builds what a node may use, with the token of the workflow's owner only. */
  private async contextFor(
    userId: string,
    node: NodeType,
  ): Promise<NodeContext> {
    const context: NodeContext = {
      env: (name) => this.config.get<string>(name),
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }),
    };
    if (node.requiresConnection) {
      const service = node.id.split('.')[0];
      context.token = await this.connections.token(userId, service);
      if (!context.token)
        throw new Error(
          `No ${service} token on your account: send PUT /connections/${service} with {"token":"..."}`,
        );
    }
    return context;
  }

  /** Returns null if this event was already processed. */
  private async run(
    workflow: Workflow,
    eventId: string,
    trigger: () => Promise<Values>,
  ): Promise<WorkflowRun | null> {
    // Claim the event before executing: at most once
    const claim = await this.runs
      .createQueryBuilder()
      .insert()
      .values({ workflowId: workflow.id, eventId, status: 'running' })
      .orIgnore()
      .returning('id')
      .execute();
    const id = (claim.raw as { id: string }[])[0]?.id;
    if (!id) return null;

    const { status, steps } = await executeWorkflow(
      workflow.definition,
      this.registry,
      (node) => this.contextFor(workflow.userId, node),
      trigger,
    );
    // update, not save: never re-create a run deleted meanwhile
    await this.runs.update({ id }, { status, steps: steps as never });
    return this.runs.findOneByOrFail({ id });
  }

  private toColumns({ name, enabled = true, trigger, steps }: SaveWorkflowDto) {
    const errors = validateDefinition({ trigger, steps }, this.registry);
    if (errors.length) throw new BadRequestException(errors);
    return {
      name,
      enabled,
      definition: { trigger, steps } as unknown as WorkflowDefinition,
    };
  }
}
