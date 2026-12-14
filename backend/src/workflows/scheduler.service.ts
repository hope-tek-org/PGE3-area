import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { WorkflowsService } from './workflows.service.js';

const TICK_MS = 20_000;
const PURGE_EVERY_MS = 3_600_000;
/** Without a completed tick for this long, the hooks are considered down. */
const STALE_MS = 120_000;

/** The hook: polls actions without any client being connected. */
@Injectable()
export class SchedulerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SchedulerService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private lastPurge = 0;
  private lastSuccess = 0;

  constructor(private readonly workflows: WorkflowsService) {}

  onApplicationBootstrap() {
    this.lastSuccess = Date.now();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  isAlive() {
    return Date.now() - this.lastSuccess < STALE_MS;
  }

  async tick(now = new Date()) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (now.getTime() - this.lastPurge >= PURGE_EVERY_MS) {
        await this.workflows.purgeOldRuns(now);
        this.lastPurge = now.getTime();
      }
      await this.workflows.runDue(now);
      this.lastSuccess = Date.now();
    } catch (error) {
      this.logger.error(error);
    } finally {
      this.busy = false;
    }
  }
}
