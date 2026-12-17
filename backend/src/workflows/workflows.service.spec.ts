import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import type { ConnectionsService } from '../connections/connections.service.js';
import { compare } from '../nodes/core/compare.js';
import type { ActionNode, ReactionNode, TriggerEvent } from '../nodes/node.js';
import { NodeRegistry } from '../nodes/registry.js';
import type { ServiceInfo } from '../nodes/service.js';
import type { WorkflowRun } from './workflow-run.entity.js';
import type { Workflow } from './workflow.entity.js';
import type { SaveWorkflowDto } from './workflows.schemas.js';
import { WorkflowsService } from './workflows.service.js';

const NOW = new Date('2026-12-14T12:00:00Z');
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

const fakeService: ServiceInfo = {
  name: 'fake',
  displayName: 'Test',
  description: 'Only for tests',
  url: 'https://example.com',
  healthUrl: 'https://example.com/health',
  color: '#000000',
  icon: '/test/icon.png',
};

/** A fake service, so that no test talks to a real third party. */
const action = {
  kind: 'action',
  id: 'fake.event',
  description: 'Something happens',
  requiresConnection: true,
  params: { channel: { type: 'string', default: 'general', description: '' } },
  outputs: { text: { type: 'string', description: '' } },
  poll: vi.fn<ActionNode['poll']>(),
  sample: vi.fn<ActionNode['sample']>(),
} satisfies ActionNode;

const reaction = {
  kind: 'reaction',
  id: 'fake.say',
  description: 'Say something',
  requiresConnection: true,
  params: { text: { type: 'string', required: true, description: '' } },
  outputs: {},
  execute: vi.fn<ReactionNode['execute']>(),
} satisfies ReactionNode;

/** The DTO as a plain object, so that it can be spread. */
type Dto = Pick<SaveWorkflowDto, keyof SaveWorkflowDto>;

const dto = (changes: Partial<Dto> = {}): Dto => ({
  name: 'Echo',
  trigger: { type: 'fake.event', params: {} },
  steps: [
    { id: 'say', type: 'fake.say', params: { text: '{{ trigger.text }}' } },
  ],
  ...changes,
});

const workflow = (changes: Partial<Workflow> = {}): Workflow => {
  const { name, trigger, steps } = dto();
  return {
    id: 'w1',
    userId: 'alice',
    name,
    enabled: true,
    definition: { trigger, steps },
    createdAt: minutesAgo(600),
    updatedAt: minutesAgo(600),
    ...changes,
  } as Workflow;
};

const event = (id: string, text = id): TriggerEvent => ({
  id,
  outputs: { text },
});

/** The run table, with its unique (workflowId, eventId) rule. */
function fakeRuns() {
  const rows: WorkflowRun[] = [];
  const repository = {
    createQueryBuilder: () => {
      let row: WorkflowRun;
      const builder = {
        insert: () => builder,
        values: (values: WorkflowRun) => ((row = values), builder),
        orIgnore: () => builder,
        returning: () => builder,
        execute: async () => {
          const taken = rows.some(
            (r) => r.workflowId === row.workflowId && r.eventId === row.eventId,
          );
          if (taken) return { raw: [] };
          const id = `run-${rows.length + 1}`;
          rows.push(Object.assign(row, { id }));
          return { raw: [{ id }] };
        },
      };
      return builder;
    },
    update: vi.fn(async ({ id }: { id: string }, changes: object) => {
      Object.assign(
        rows.find((r) => r.id === id)!,
        changes,
      );
    }),
    findOneByOrFail: async ({ id }: { id: string }) =>
      rows.find((r) => r.id === id)!,
    find: vi.fn(async () => rows),
    delete: vi.fn(async () => {}),
  };
  return { rows, repository };
}

function make(env: Record<string, string> = {}) {
  const workflows = {
    create: vi.fn((columns: object) => columns),
    save: vi.fn(async (entity: object) => entity),
    find: vi.fn(async () => [workflow()]),
    findBy: vi.fn(async (_where: object) => [workflow()]),
    findOneBy: vi.fn(async (_where: object): Promise<Workflow | null> => {
      return workflow();
    }),
    remove: vi.fn(async () => {}),
  };
  const runs = fakeRuns();
  const connections = {
    token: vi.fn(async (userId: string): Promise<string | undefined> => {
      return `token-of-${userId}`;
    }),
  };
  const service = new WorkflowsService(
    workflows as unknown as Repository<Workflow>,
    runs.repository as unknown as Repository<WorkflowRun>,
    new NodeRegistry([compare, action, reaction], [fakeService]),
    connections as unknown as ConnectionsService,
    { get: (name: string) => env[name] } as unknown as ConfigService,
  );
  const error = vi
    .spyOn(service['logger'], 'error')
    .mockImplementation(() => {});
  return { service, workflows, runs, connections, error };
}

beforeEach(() => {
  action.poll.mockReset().mockResolvedValue([]);
  action.sample.mockReset().mockResolvedValue({ text: 'sample' });
  reaction.execute.mockReset().mockResolvedValue({});
});

describe('WorkflowsService', () => {
  it('refuses a retention that is not a positive number', () => {
    for (const value of ['0', '-1', 'month']) {
      expect(() => make({ RUN_RETENTION_DAYS: value })).toThrow(
        'RUN_RETENTION_DAYS',
      );
    }
  });

  describe('saving', () => {
    it('creates an enabled workflow owned by the user', async () => {
      const { service } = make();
      const { name, trigger, steps } = dto();
      await expect(service.create('alice', dto())).resolves.toEqual({
        userId: 'alice',
        name,
        enabled: true,
        definition: { trigger, steps },
      });
    });

    it('saves nothing when the definition is invalid', () => {
      const { service, workflows } = make();
      expect(() => service.create('alice', dto({ steps: [] }))).toThrow(
        BadRequestException,
      );
      expect(workflows.save).not.toHaveBeenCalled();
    });

    it('changes only the fields that are sent', async () => {
      const { service } = make();
      const updated = await service.update('alice', 'w1', { enabled: false });
      expect(updated).toMatchObject({
        name: 'Echo',
        enabled: false,
        definition: workflow().definition,
      });
    });

    it('validates a new trigger against the existing steps', async () => {
      const { service, workflows } = make();
      await expect(
        service.update('alice', 'w1', {
          trigger: { type: 'fake.unknown', params: {} },
        }),
      ).rejects.toThrow(BadRequestException);
      expect(workflows.save).not.toHaveBeenCalled();
    });
  });

  describe('reading and deleting', () => {
    it('only ever looks among the workflows of the user', async () => {
      const { service, workflows } = make();
      await service.findAll('alice');
      await service.findOne('alice', 'w1');
      expect(workflows.find).toHaveBeenCalledWith({
        where: { userId: 'alice' },
        order: { createdAt: 'ASC' },
      });
      expect(workflows.findOneBy).toHaveBeenCalledWith({
        id: 'w1',
        userId: 'alice',
      });
    });

    it('answers 404 for a missing or foreign workflow', async () => {
      const { service, workflows, runs } = make();
      workflows.findOneBy.mockResolvedValue(null);
      await expect(service.findOne('bob', 'w1')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.remove('bob', 'w1')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findRuns('bob', 'w1')).rejects.toThrow(
        NotFoundException,
      );
      expect(workflows.remove).not.toHaveBeenCalled();
      expect(runs.repository.find).not.toHaveBeenCalled();
    });

    it('removes a workflow', async () => {
      const { service, workflows } = make();
      await service.remove('alice', 'w1');
      expect(workflows.remove).toHaveBeenCalledWith(workflow());
    });

    it('returns the 50 latest runs', async () => {
      const { service, runs } = make();
      await service.findRuns('alice', 'w1');
      expect(runs.repository.find).toHaveBeenCalledWith({
        where: { workflowId: 'w1' },
        order: { createdAt: 'DESC' },
        take: 50,
      });
    });

    it('purges the runs older than the retention', async () => {
      const { service, runs } = make({ RUN_RETENTION_DAYS: '1' });
      await service.purgeOldRuns(NOW);
      expect(runs.repository.delete).toHaveBeenCalledWith({
        createdAt: expect.objectContaining({ value: minutesAgo(24 * 60) }),
      });
    });
  });

  describe('run now', () => {
    it('runs on a sample event, with default params', async () => {
      const { service } = make();
      const run = await service.runNow('alice', 'w1');
      expect(run).toMatchObject({ status: 'success' });
      expect(run.eventId).toMatch(/^manual:/);
      expect(action.sample).toHaveBeenCalledWith(
        { channel: 'general' },
        expect.objectContaining({ token: 'token-of-alice' }),
      );
      expect(reaction.execute).toHaveBeenCalledWith(
        { text: 'sample' },
        expect.objectContaining({ token: 'token-of-alice' }),
      );
    });

    it('refuses a disabled workflow', async () => {
      const { service, workflows, runs } = make();
      workflows.findOneBy.mockResolvedValue(workflow({ enabled: false }));
      await expect(service.runNow('alice', 'w1')).rejects.toThrow('disabled');
      expect(runs.rows).toEqual([]);
    });

    it('records a failed run when the user has no token', async () => {
      const { service, connections } = make();
      connections.token.mockResolvedValue(undefined);
      const run = await service.runNow('alice', 'w1');
      expect(run.status).toBe('failed');
      expect(run.steps[0].error).toContain('PUT /connections/fake');
      expect(action.sample).not.toHaveBeenCalled();
    });

    it('records a failed run when the action no longer exists', async () => {
      const { service, workflows } = make();
      workflows.findOneBy.mockResolvedValue(
        workflow({
          definition: {
            trigger: { type: 'gone.event', params: {} },
            steps: [],
          },
        }),
      );
      const run = await service.runNow('alice', 'w1');
      expect(run.steps[0].error).toBe('Unknown action "gone.event"');
    });
  });

  describe('scheduled runs', () => {
    it('only asks for enabled workflows', async () => {
      const { service, workflows } = make();
      await service.runDue(NOW);
      expect(workflows.findBy).toHaveBeenCalledWith({ enabled: true });
    });

    it('runs each new event once, with the token of the owner', async () => {
      const { service, runs } = make();
      action.poll.mockResolvedValue([event('a'), event('b')]);
      await service.runDue(NOW);
      await service.runDue(NOW);
      expect(runs.rows.map((r) => r.eventId)).toEqual(['a', 'b']);
      expect(reaction.execute.mock.calls.map(([params]) => params)).toEqual([
        { text: 'a' },
        { text: 'b' },
      ]);
    });

    it('looks back one hour at most', async () => {
      const { service } = make();
      await service.runDue(NOW);
      expect(action.poll.mock.calls[0][2]).toEqual(minutesAgo(60));
    });

    it('never looks back before the last save', async () => {
      const { service, workflows } = make();
      workflows.findBy.mockResolvedValue([
        workflow({ updatedAt: minutesAgo(5) }),
      ]);
      await service.runDue(NOW);
      expect(action.poll.mock.calls[0][2]).toEqual(minutesAgo(5));
    });

    it('logs a persistent problem once, until it is solved', async () => {
      const { service, error } = make();
      action.poll.mockRejectedValue(new Error('GitHub is down'));
      await service.runDue(NOW);
      await service.runDue(NOW);
      expect(error).toHaveBeenCalledTimes(1);

      action.poll.mockResolvedValueOnce([]);
      await service.runDue(NOW);
      await service.runDue(NOW);
      expect(error).toHaveBeenCalledTimes(2);
    });

    it('keeps going when one workflow is broken', async () => {
      const { service, workflows, runs } = make();
      workflows.findBy.mockResolvedValue([
        workflow({ id: 'broken' }),
        workflow({
          id: 'gone',
          definition: {
            trigger: { type: 'gone.event', params: {} },
            steps: [],
          },
        }),
        workflow({ id: 'fine' }),
      ]);
      action.poll
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValue([event('a')]);
      await service.runDue(NOW);
      expect(runs.rows.map((r) => r.workflowId)).toEqual(['fine']);
    });

    it('handles more workflows than one batch', async () => {
      const { service, workflows } = make();
      workflows.findBy.mockResolvedValue(
        Array.from({ length: 25 }, (_, i) => workflow({ id: `w${i}` })),
      );
      await service.runDue(NOW);
      expect(action.poll).toHaveBeenCalledTimes(25);
    });
  });

  it('gives nodes the environment and a fetch with a timeout', async () => {
    const fetched = vi.fn(async () => new Response());
    vi.stubGlobal('fetch', fetched);
    const { service } = make({ REGION: 'eu' });
    action.sample.mockImplementation(async (_params, context) => {
      await context.fetch('https://example.com');
      return { text: context.env('REGION') };
    });
    const run = await service.runNow('alice', 'w1');
    expect(run.steps[0].outputs).toEqual({ text: 'eu' });
    expect(fetched).toHaveBeenCalledWith('https://example.com', {
      signal: expect.any(AbortSignal),
    });
    vi.unstubAllGlobals();
  });
});
