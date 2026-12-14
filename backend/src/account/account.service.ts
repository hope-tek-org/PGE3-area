import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { In, Repository } from 'typeorm';
import { ConnectionsService } from '../connections/connections.service.js';
import { User } from '../users/user.entity.js';
import { WorkflowRun } from '../workflows/workflow-run.entity.js';
import { Workflow } from '../workflows/workflow.entity.js';

@Injectable()
export class AccountService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Workflow)
    private readonly workflows: Repository<Workflow>,
    @InjectRepository(WorkflowRun)
    private readonly runs: Repository<WorkflowRun>,
    private readonly connections: ConnectionsService,
  ) {}

  /** Everything we hold about the user, except the password hash and tokens. */
  async export(userId: string) {
    const account = await this.users.findOneByOrFail({ id: userId });
    const workflows = await this.workflows.findBy({ userId });
    const runs = await this.runs.findBy({
      workflowId: In(workflows.map((w) => w.id)),
    });
    return {
      exportedAt: new Date(),
      account,
      connections: await this.connections.findAll(userId),
      workflows,
      runs,
    };
  }

  /** The database cascades to tokens, workflows and runs. */
  async delete(userId: string, password: string) {
    const user = await this.users.findOneOrFail({
      select: { id: true, passwordHash: true },
      where: { id: userId },
    });
    if (!(await argon2.verify(user.passwordHash, password))) {
      throw new ForbiddenException(
        'Wrong password: the password in the body does not match this account, nothing was deleted',
      );
    }
    await this.users.delete({ id: userId });
  }
}
