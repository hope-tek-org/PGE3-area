import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { NodeRegistry } from '../nodes/registry.js';
import { SchedulerService } from '../workflows/scheduler.service.js';

/** Below one second, so the endpoint always answers within it. */
const TIMEOUT_MS = 700;
/** Third parties are asked at most this often, whoever calls /health. */
const CACHE_MS = 30_000;

export interface Check {
  status: 'up' | 'down';
  required: boolean;
}

export interface Health {
  status: 'up' | 'degraded' | 'down';
  checks: Record<string, Check>;
}

const check = (up: boolean, required: boolean): Check => ({
  status: up ? 'up' : 'down',
  required,
});

@Injectable()
export class HealthService {
  private databaseProbe?: Promise<boolean>;
  private readonly probes = new Map<
    string,
    { at: number; up: Promise<boolean> }
  >();

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduler: SchedulerService,
    private readonly registry: NodeRegistry,
  ) {}

  /** Only statuses are returned: never an error message or a URL. */
  async check(): Promise<Health> {
    // Third parties come from the nodes: there is no second list
    const urls = new Map<string, string>();
    for (const node of this.registry.all()) {
      if (node.healthUrl) urls.set(node.id.split('.')[0], node.healthUrl);
    }
    const [database, ...thirdParties] = await Promise.all([
      this.database(),
      ...[...urls].map(
        async ([service, url]) =>
          [service, check(await this.reachable(url), false)] as const,
      ),
    ]);
    const checks: Record<string, Check> = {
      database: check(database, true),
      scheduler: check(this.scheduler.isAlive(), true),
      ...Object.fromEntries(thirdParties),
    };
    const down = Object.values(checks).filter((c) => c.status === 'down');
    const status = down.some((c) => c.required)
      ? 'down'
      : down.length
        ? 'degraded'
        : 'up';
    return { status, checks };
  }

  private database(): Promise<boolean> {
    // One probe at a time: queries must not pile up while the database hangs
    this.databaseProbe ??= this.dataSource
      .query('SELECT 1')
      .then(
        () => true,
        () => false,
      )
      .finally(() => (this.databaseProbe = undefined));

    let timer: NodeJS.Timeout;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), TIMEOUT_MS);
    });
    return Promise.race([this.databaseProbe, timeout]).finally(() =>
      clearTimeout(timer),
    );
  }

  /** Any answer below 500 counts: this tests reachability, not credentials. */
  private reachable(url: string): Promise<boolean> {
    const cached = this.probes.get(url);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.up;

    const up = fetch(url, {
      headers: { 'User-Agent': 'area' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).then(
      (response) => response.status < 500,
      () => false,
    );
    this.probes.set(url, { at: Date.now(), up });
    return up;
  }
}
