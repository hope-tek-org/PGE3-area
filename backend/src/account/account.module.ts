import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConnectionsModule } from '../connections/connections.module.js';
import { User } from '../users/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import { WorkflowRun } from '../workflows/workflow-run.entity.js';
import { Workflow } from '../workflows/workflow.entity.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Workflow, WorkflowRun]),
    UsersModule,
    ConnectionsModule,
  ],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
