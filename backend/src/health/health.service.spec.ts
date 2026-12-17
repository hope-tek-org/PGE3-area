import type { DataSource } from 'typeorm';
import { NODE_TYPES, SERVICES } from '../nodes/index.js';
import { NodeRegistry } from '../nodes/registry.js';
import type { SchedulerService } from '../workflows/scheduler.service.js';
import { HealthService } from './health.service.js';

let alive = true;
let query: () => Promise<unknown>;
let internet: (url: string) => Promise<Response>;
let clock = 1_000_000;

const service = () =>
  new HealthService(
    { query: () => query() } as unknown as DataSource,
    { isAlive: () => alive } as unknown as SchedulerService,
    new NodeRegistry(NODE_TYPES, SERVICES),
  );
const statuses = (checks: Record<string, { status: string }>) =>
  Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, v.status]));

beforeEach(() => {
  alive = true;
  query = async () => [{ '?column?': 1 }];
  internet = async () => new Response('');
  clock += 60_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => internet(url)),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('HealthService', () => {
  it('is up when every dependency is up', async () => {
    const health = await service().check();
    expect(health.status).toBe('up');
    expect(statuses(health.checks)).toEqual({
      database: 'up',
      scheduler: 'up',
      github: 'up',
    });
  });

  it('marks required dependencies as required, third parties as optional', async () => {
    const { checks } = await service().check();
    expect(checks.database.required).toBe(true);
    expect(checks.scheduler.required).toBe(true);
    expect(checks.github.required).toBe(false);
  });

  it('is down when the database fails', async () => {
    query = async () => {
      throw new Error('connection refused');
    };
    const health = await service().check();
    expect(health.status).toBe('down');
    expect(statuses(health.checks)).toMatchObject({
      database: 'down',
      scheduler: 'up',
    });
  });

  it('is down when the hooks stopped', async () => {
    alive = false;
    const health = await service().check();
    expect(health.status).toBe('down');
    expect(health.checks.scheduler.status).toBe('down');
  });

  it('is only degraded when a third party fails', async () => {
    internet = async (url) =>
      url.includes('github')
        ? new Response('', { status: 503 })
        : new Response('');
    const health = await service().check();
    expect(health.status).toBe('degraded');
    expect(statuses(health.checks)).toMatchObject({
      github: 'down',
      database: 'up',
    });
  });

  it('treats an unreachable third party like a failing one', async () => {
    internet = async () => {
      throw new TypeError('fetch failed');
    };
    const health = await service().check();
    expect(health.status).toBe('degraded');
    expect(health.checks.github.status).toBe('down');
  });

  it('counts a client error as reachable: it tests the network, not credentials', async () => {
    internet = async () => new Response('', { status: 401 });
    expect((await service().check()).status).toBe('up');
  });

  it('is down, not degraded, when a required and an optional dependency fail', async () => {
    alive = false;
    internet = async () => new Response('', { status: 500 });
    expect((await service().check()).status).toBe('down');
  });

  it('asks each third party at most once every 30 seconds', async () => {
    const health = service();
    await health.check();
    await health.check();
    expect(fetch).toHaveBeenCalledTimes(1); // github, once
    clock += 29_000;
    await health.check();
    expect(fetch).toHaveBeenCalledTimes(1);
    clock += 2_000;
    await health.check();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never exposes an error message, a URL or a connection string', async () => {
    query = async () => {
      throw new Error(
        'password authentication failed for postgres://u:hunter2@db',
      );
    };
    internet = async () => {
      throw new Error('getaddrinfo ENOTFOUND api.github.com');
    };
    const body = JSON.stringify(await service().check());
    expect(body).not.toMatch(/hunter2|postgres:|ENOTFOUND|https?:|Error/);
  });

  it('does not pile queries up behind a database that hangs', async () => {
    let calls = 0;
    query = () => {
      calls += 1;
      return new Promise(() => {});
    };
    const health = service();
    await Promise.all([health.check(), health.check(), health.check()]);
    expect(calls).toBe(1);
  });
});
