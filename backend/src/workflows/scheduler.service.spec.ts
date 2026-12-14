import { SchedulerService } from './scheduler.service.js';
import type { WorkflowsService } from './workflows.service.js';

const make = (
  overrides: Partial<
    Record<'runDue' | 'purgeOldRuns', () => Promise<void>>
  > = {},
) => {
  const workflows = {
    runDue: vi.fn(overrides.runDue ?? (async () => {})),
    purgeOldRuns: vi.fn(overrides.purgeOldRuns ?? (async () => {})),
  };
  return {
    workflows,
    scheduler: new SchedulerService(workflows as unknown as WorkflowsService),
  };
};

describe('SchedulerService', () => {
  afterEach(() => vi.useRealTimers());

  it('hands the time of the tick to the workflows', async () => {
    const { scheduler, workflows } = make();
    const now = new Date('2026-12-14T07:00:00Z');
    await scheduler.tick(now);
    expect(workflows.runDue).toHaveBeenCalledWith(now);
  });

  it('never runs two ticks at once', async () => {
    let finish = () => {};
    const { scheduler, workflows } = make({
      runDue: () => new Promise<void>((resolve) => (finish = resolve)),
    });
    const first = scheduler.tick();
    await vi.waitFor(() => expect(workflows.runDue).toHaveBeenCalledTimes(1));
    await scheduler.tick(); // returns at once: the first is still running
    expect(workflows.runDue).toHaveBeenCalledTimes(1);
    finish();
    await first;
    // Once the first is done, the next tick runs
    const next = scheduler.tick();
    await vi.waitFor(() => expect(workflows.runDue).toHaveBeenCalledTimes(2));
    finish();
    await next;
  });

  it('survives a failing tick and tries again', async () => {
    const runDue = vi
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(undefined);
    const { scheduler } = make({ runDue });
    vi.spyOn(scheduler['logger'], 'error').mockImplementation(() => {});
    await expect(scheduler.tick()).resolves.toBeUndefined();
    await scheduler.tick();
    expect(runDue).toHaveBeenCalledTimes(2);
  });

  it('purges old runs once an hour, not at every tick', async () => {
    const { scheduler, workflows } = make();
    const start = new Date('2026-12-14T07:00:00Z').getTime();
    await scheduler.tick(new Date(start));
    await scheduler.tick(new Date(start + 20_000));
    await scheduler.tick(new Date(start + 3_599_000));
    expect(workflows.purgeOldRuns).toHaveBeenCalledTimes(1);
    await scheduler.tick(new Date(start + 3_600_000));
    expect(workflows.purgeOldRuns).toHaveBeenCalledTimes(2);
  });

  it('reports itself dead after two minutes without a completed tick', async () => {
    vi.useFakeTimers();
    const { scheduler } = make({
      runDue: async () => {
        throw new Error('db down');
      },
    });
    vi.spyOn(scheduler['logger'], 'error').mockImplementation(() => {});
    scheduler.onApplicationBootstrap();
    expect(scheduler.isAlive()).toBe(true);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(scheduler.isAlive()).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(scheduler.isAlive()).toBe(false);
    scheduler.onApplicationShutdown();
  });

  it('is alive again as soon as a tick completes', async () => {
    vi.useFakeTimers();
    let failing = true;
    const { scheduler } = make({
      runDue: async () => {
        if (failing) throw new Error('db down');
      },
    });
    vi.spyOn(scheduler['logger'], 'error').mockImplementation(() => {});
    scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(130_000);
    expect(scheduler.isAlive()).toBe(false);
    failing = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(scheduler.isAlive()).toBe(true);
    scheduler.onApplicationShutdown();
  });
});
