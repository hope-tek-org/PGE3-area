import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { SchedulerService } from '../src/workflows/scheduler.service.js';

/** Needs PostgreSQL. Third parties are faked. */
describe('Health (e2e)', () => {
  let app: INestApplication;
  let now = Date.now();
  let thirdParty: (url: string, init?: RequestInit) => Promise<Response>;

  const get = () => request(app.getHttpServer()).get('/health');

  beforeAll(async () => {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      thirdParty(url, init),
    );
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  beforeEach(() => {
    thirdParty = async () => new Response('');
    // Jump past the third party cache, keeping the scheduler alive
    now += 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    (app.get(SchedulerService) as any).lastSuccess = now;
  });

  afterEach(() => vi.restoreAllMocks());

  it('reports each dependency', async () => {
    const { body } = await get().expect(200);
    const up = (required: boolean) => ({ status: 'up', required });
    expect(body).toEqual({
      status: 'up',
      checks: {
        database: up(true),
        scheduler: up(true),
        github: up(false),
      },
    });
  });

  it('stays 200 but degraded when a third party fails', async () => {
    thirdParty = async (url) =>
      new Response('', { status: url.includes('github') ? 502 : 404 });
    const { body } = await get().expect(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.github.status).toBe('down');
    expect(body.checks.database.status).toBe('up');
  });

  it('identifies a failing database without leaking the error', async () => {
    vi.spyOn(app.get(DataSource), 'query').mockRejectedValue(
      new Error('postgres://user:secret@host'),
    );
    const { body } = await get().expect(503);
    expect(body.checks.database.status).toBe('down');
    expect(JSON.stringify(body)).not.toMatch(/secret|postgres|Error/);
  });

  it('fails when the scheduler stopped working', async () => {
    (app.get(SchedulerService) as any).lastSuccess = now - 121_000;
    const { body } = await get().expect(503);
    expect(body.checks.scheduler.status).toBe('down');
    expect(body.checks.database.status).toBe('up');
  });

  it('answers within one second when everything hangs', async () => {
    let release = () => {};
    vi.spyOn(app.get(DataSource), 'query').mockReturnValue(
      new Promise<void>((resolve) => (release = resolve)),
    );
    thirdParty = (_, init) =>
      new Promise((_resolve, reject) =>
        init!.signal!.addEventListener('abort', () => reject(new Error())),
      );
    const start = performance.now();
    const { body } = await get().expect(503);
    release();

    expect(performance.now() - start).toBeLessThan(1000);
    expect(body.checks.database.status).toBe('down');
    expect(body.checks.github.status).toBe('down');
  });
});
