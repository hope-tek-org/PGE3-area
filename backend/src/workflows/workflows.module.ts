import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConnectionsModule } from '../connections/connections.module.js';
import { UsersModule } from '../users/users.module.js';
import { SchedulerService } from './scheduler.service.js';
import { WorkflowRun } from './workflow-run.entity.js';
import { Workflow } from './workflow.entity.js';
import { WorkflowsController } from './workflows.controller.js';
import { WorkflowsService } from './workflows.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Workflow, WorkflowRun]),
    ConnectionsModule,
    UsersModule,
  ],
  controllers: [WorkflowsController],
  providers: [WorkflowsService, SchedulerService],
  exports: [SchedulerService],
})
export class WorkflowsModule {}
