import { Logger, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { SchedulerService } from '../src/workflows/scheduler.service.js';
import {
  FakeInternet,
  TestUsers,
  createApp,
  exampleWorkflow,
  type TestUser,
} from './support.js';

/**
 * Needs PostgreSQL. What a user sees when GitHub misbehaves: the run fails,
 * says why, and has no side effect it should not have.
 */
describe('Third parties (e2e)', () => {
  let app: INestApplication;
  let users: TestUsers;
  let user: TestUser;
  let id: string;
  const internet = new FakeInternet();
  const http = () => request(app.getHttpServer());
  const run = async () =>
    (await http().post(`/workflows/${id}/run`).set(user.auth).expect(200)).body;
  const failure = (result: { steps: { status: string; error?: string }[] }) =>
    result.steps.find((s) => s.status === 'failed');
  const ids = (result: { steps: { id: string }[] }) =>
    result.steps.map((s) => s.id);

  beforeAll(async () => {
    vi.stubGlobal('fetch', internet.fetch);
    app = await createApp();
    users = new TestUsers(app);
    user = await users.register();
    await http()
      .put('/connections/github')
      .set(user.auth)
      .send({ token: 'ghp_x' })
      .expect(204);
    id = (
      await http()
        .post('/workflows')
        .set(user.auth)
        .send(exampleWorkflow())
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await users.cleanup();
    vi.unstubAllGlobals();
    await app.close();
  });

  beforeEach(() => {
    internet.reset();
    internet.open('Login bug');
  });
  afterEach(() => vi.restoreAllMocks());

  describe('GitHub, the action', () => {
    it.each([
      [401, /401.*invalid or expired.*PUT \/connections\/github/],
      [403, /403.*Issues: Read and write/],
      [404, /404.*repository does not exist/],
      [500, /500.*unexpected GitHub answer/],
    ])(
      'fails the run on a GitHub %i and acts on nothing',
      async (status, message) => {
        internet.githubStatus = status;
        const result = await run();
        expect(result.status).toBe('failed');
        expect(result.steps).toHaveLength(1);
        expect(failure(result)).toMatchObject({
          id: 'trigger',
          error: expect.stringMatching(message),
        });
        expect(internet.labelled).toEqual([]);
      },
    );

    it('fails when GitHub cannot be reached at all', async () => {
      internet.githubUnreachable = true;
      const result = await run();
      expect(result.status).toBe('failed');
      expect(failure(result)).toMatchObject({
        id: 'trigger',
        error: expect.stringContaining('fetch failed'),
      });
    });

    it('records the failed run so the user can read it', async () => {
      internet.githubStatus = 500;
      const failed = await run();
      const { body } = await http()
        .get(`/workflows/${id}/runs`)
        .set(user.auth)
        .expect(200);
      expect(
        body.find((r: { id: string }) => r.id === failed.id),
      ).toMatchObject({ status: 'failed' });
    });
  });

  describe('GitHub, the reaction', () => {
    it.each([
      [401, /401.*invalid or expired.*PUT \/connections\/github/],
      [403, /403.*Issues: Read and write/],
      [404, /404.*repository does not exist/],
      [410, /410.*issues are disabled/],
      [422, /422.*refused the issue content/],
      [500, /500.*unexpected GitHub answer/],
    ])(
      'turns a GitHub %i into an actionable failure',
      async (status, message) => {
        internet.labelsStatus = status;
        const result = await run();
        expect(result.status).toBe('failed');
        expect(failure(result)).toMatchObject({
          id: 'bug_label',
          error: expect.stringMatching(message),
        });
        // The trigger and the condition did run: the record shows how far it went
        expect(ids(result)).toEqual(['trigger', 'is_bug', 'bug_label']);
      },
    );

    it('relays the reason given by GitHub', async () => {
      internet.labelsStatus = 422;
      internet.githubMessage = 'Validation Failed';
      expect(failure(await run())?.error).toContain('Validation Failed');
    });

    it('fails when GitHub silently drops the labels', async () => {
      internet.keepLabels = false;
      const result = await run();
      expect(result.status).toBe('failed');
      expect(failure(result)?.error).toMatch(/did not apply the labels/);
    });

    it('does not retry by itself: a failed event is not replayed', async () => {
      // Documents the current at-most-once rule (see ENG-RETRY): the issue's
      // event id is claimed by the failed run and is never processed again.
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const { body } = await http()
        .post('/workflows')
        .set(user.auth)
        .send(exampleWorkflow())
        .expect(201);
      // An issue opened in the same second as the save would count as new
      internet.repoIssues = [];
      const opened = internet.open('Another bug');

      internet.labelsStatus = 500;
      const scheduler = app.get(SchedulerService);
      await scheduler.tick();
      internet.labelsStatus = 200;
      await scheduler.tick();

      const runs = (
        await http().get(`/workflows/${body.id}/runs`).set(user.auth)
      ).body;
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({
        status: 'failed',
        eventId: `issue:${opened.id}`,
      });
      expect(opened.labels).toEqual([]);

      // A manual run is a new event, so it goes through
      const manual = await http()
        .post(`/workflows/${body.id}/run`)
        .set(user.auth)
        .expect(200);
      expect(manual.body.status).toBe('success');
      expect(manual.body.eventId).not.toBe(runs[0].eventId);
    });
  });

  it('bounds every outbound call with a timeout', async () => {
    await run();
    // One call to read the issue, one to label it
    expect(internet.signals.length).toBeGreaterThanOrEqual(2);
    for (const signal of internet.signals) {
      expect(signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('only talks to the host of the declared service', async () => {
    await run();
    const hosts = new Set(internet.urls.map((u) => new URL(u).host));
    expect([...hosts]).toEqual(['api.github.com']);
  });
});
