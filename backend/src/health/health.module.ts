import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

@Module({
  imports: [WorkflowsModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
