// `then` is a branch name in the workflow model, not a promise
/* oxlint-disable unicorn/no-thenable */
import { Logger, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { SchedulerService } from '../src/workflows/scheduler.service.js';
import { WorkflowsService } from '../src/workflows/workflows.service.js';
import {
  FakeInternet,
  TestUsers,
  createApp,
  exampleWorkflow,
  type TestUser,
} from './support.js';

/** Needs PostgreSQL. GitHub is faked. */
describe('Workflows (e2e)', () => {
  let app: INestApplication;
  let users: TestUsers;
  let me: TestUser;
  const internet = new FakeInternet();
  const http = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const create = async (workflow: object = exampleWorkflow(), user = me) =>
    (await http().post('/workflows').set(user.auth).send(workflow).expect(201))
      .body as { id: string };
  const run = async (id: string, user = me) =>
    (await http().post(`/workflows/${id}/run`).set(user.auth).expect(200)).body;
  const runs = async (id: string, user = me) =>
    (await http().get(`/workflows/${id}/runs`).set(user.auth).expect(200))
      .body as { id: string; status: string; eventId: string }[];
  const patch = (id: string, body: object, status = 200) =>
    http().patch(`/workflows/${id}`).set(me.auth).send(body).expect(status);
  const ids = (result: { steps: { id: string }[] }) =>
    result.steps.map((s) => s.id);
  const issue = (id: string, params: object = {}) => ({
    id,
    type: 'github.create_issue',
    params: { repository: 'o/r', title: `Issue ${id}`, ...params },
  });
  const connect = (user: TestUser, token = `token-${user.id}`) =>
    http()
      .put('/connections/github')
      .set(user.auth)
      .send({ token })
      .expect(204);

  beforeAll(async () => {
    vi.stubGlobal('fetch', internet.fetch);
    app = await createApp();
    users = new TestUsers(app);
    me = await users.register();
    await connect(me, 'token-main');
  });

  afterAll(async () => {
    await users.cleanup();
    vi.unstubAllGlobals();
    await app.close();
  });

  beforeEach(() => internet.reset());
  afterEach(() => vi.restoreAllMocks());

  describe('running end to end', () => {
    it('takes the then branch when the title says bug', async () => {
      const opened = internet.open('Login bug on Safari');
      const result = await run((await create()).id);
      expect(result.status).toBe('success');
      expect(ids(result)).toEqual(['trigger', 'is_bug', 'bug_label']);
      expect(result.steps[0].outputs).toMatchObject({
        repository: 'o/r',
        number: opened.number,
        title: 'Login bug on Safari',
      });
      expect(internet.labelled).toEqual([
        { repository: 'o/r', number: opened.number, labels: ['bug'] },
      ]);
      expect(opened.labels).toEqual(['bug']);
    });

    it('takes the else branch otherwise, and only that one', async () => {
      const opened = internet.open('Add a dark mode');
      const result = await run((await create()).id);
      expect(ids(result)).toEqual(['trigger', 'is_bug', 'backlog_label']);
      expect(internet.labelled).toEqual([
        { repository: 'o/r', number: opened.number, labels: ['backlog'] },
      ]);
    });

    it('ignores the case of the title', async () => {
      internet.open('BUG: crash at start');
      const result = await run((await create()).id);
      expect(ids(result)).toContain('bug_label');
    });

    it('does nothing when the branch that applies is empty', async () => {
      const workflow = exampleWorkflow();
      delete workflow.steps[0].else;
      const { id } = await create(workflow);

      internet.open('Add a dark mode');
      const idle = await run(id);
      expect(idle.status).toBe('success');
      expect(ids(idle)).toEqual(['trigger', 'is_bug']);
      expect(internet.labelled).toEqual([]);

      internet.open('Crash: bug');
      await run(id);
      expect(internet.labelled).toHaveLength(1);
    });

    it('runs several reactions in a branch, each using the previous result', async () => {
      internet.open('Login bug');
      const workflow = exampleWorkflow();
      workflow.steps[0].then = [
        issue('first', { title: 'Bug: {{ trigger.title }}' }),
        issue('second', { body: 'Follow-up of {{ first.url }}' }),
        issue('third', { body: 'See {{ second.url }}' }),
        issue('fourth', { body: 'See {{ third.url }}' }),
        issue('fifth', { body: 'See {{ fourth.url }}' }),
      ];
      const { id } = await create(workflow);

      const result = await run(id);
      expect(result.status).toBe('success');
      expect(ids(result)).toEqual([
        'trigger',
        'is_bug',
        'first',
        'second',
        'third',
        'fourth',
        'fifth',
      ]);
      expect(internet.created.map((i) => i.title)).toEqual([
        'Bug: Login bug',
        'Issue second',
        'Issue third',
        'Issue fourth',
        'Issue fifth',
      ]);
      expect(internet.created[1].body).toBe(
        'Follow-up of https://github.com/o/r/issues/1',
      );
      expect(internet.created[4].body).toBe(
        'See https://github.com/o/r/issues/4',
      );
    });

    it('runs a workflow without condition, and one with a single reaction', async () => {
      internet.open('Anything');
      const workflow = exampleWorkflow();
      workflow.steps = [issue('one'), issue('two')];
      const long = await run((await create(workflow)).id);
      expect(ids(long)).toEqual(['trigger', 'one', 'two']);

      workflow.steps = [issue('only')];
      const short = await run((await create(workflow)).id);
      expect(ids(short)).toEqual(['trigger', 'only']);
    });

    it('stops at the first failing step and keeps the earlier reactions', async () => {
      internet.open('Anything');
      const workflow = exampleWorkflow();
      workflow.steps = [
        issue('ok'),
        issue('bad', { labels: ['x'] }),
        issue('never'),
      ];
      internet.keepLabels = false;
      const result = await run((await create(workflow)).id);

      expect(result.status).toBe('failed');
      expect(ids(result)).toEqual(['trigger', 'ok', 'bad']);
      expect(internet.created.map((i) => i.title)).toEqual([
        'Issue ok',
        'Issue bad',
      ]);
    });

    it('fails the run, and says why, when the repository has no issue to run on', async () => {
      const result = await run((await create()).id);
      expect(result.status).toBe('failed');
      expect(result.steps).toEqual([
        {
          id: 'trigger',
          type: 'github.new_issue',
          status: 'failed',
          error: expect.stringMatching(/No issue in o\/r to run on/),
        },
      ]);
      expect(internet.labelled).toEqual([]);
    });

    it('starts a manual workflow only when asked, unless it is disabled', async () => {
      const workflow = exampleWorkflow();
      workflow.trigger = { type: 'core.manual', params: {} };
      workflow.steps = [
        issue('asked', { title: 'Asked at {{ trigger.triggered_at }}' }),
      ];
      const { id } = await create(workflow);

      await app.get(SchedulerService).tick();
      expect(internet.created).toHaveLength(0);

      expect((await run(id)).status).toBe('success');
      expect(internet.created[0].title).toMatch(/^Asked at \d{4}-\d\d-\d\dT/);

      await patch(id, { enabled: false });
      const { body } = await http()
        .post(`/workflows/${id}/run`)
        .set(me.auth)
        .expect(409);
      expect(body.message).toMatch(/PATCH \/workflows\/.* \{"enabled":true\}/);
    });

    it('keeps the history of runs, newest first', async () => {
      internet.open('Login bug');
      const { id } = await create();
      const first = await run(id);
      const second = await run(id);
      const body = await runs(id);
      expect(body.map((r) => r.id)).toEqual([second.id, first.id]);
      expect((body[0] as any).steps.map((s: { id: string }) => s.id)).toEqual([
        'trigger',
        'is_bug',
        'bug_label',
      ]);
    });
  });

  describe('saving', () => {
    it('stores the workflow as sent and lists it', async () => {
      const sent = exampleWorkflow();
      const { id } = await create(sent);
      const { body } = await http()
        .get(`/workflows/${id}`)
        .set(me.auth)
        .expect(200);
      expect(body).toMatchObject({
        id,
        userId: me.id,
        name: sent.name,
        enabled: true,
        definition: { trigger: sent.trigger, steps: sent.steps },
      });
      const list = (await http().get('/workflows').set(me.auth).expect(200))
        .body;
      expect(list.map((w: { id: string }) => w.id)).toContain(id);
    });

    it('does not bound the number of reactions', async () => {
      const workflow = exampleWorkflow();
      workflow.steps = Array.from({ length: 12 }, (_, i) => issue(`step_${i}`));
      await http().post('/workflows').set(me.auth).send(workflow).expect(201);
    });

    it.each<[string, (w: any) => void]>([
      ['no else branch', (w) => delete w.steps[0].else],
      ['an empty else branch', (w) => (w.steps[0].else = [])],
      ['an empty then branch', (w) => (w.steps[0].then = [])],
    ])('accepts a condition with %s', async (_, change) => {
      const workflow = exampleWorkflow();
      change(workflow);
      await http().post('/workflows').set(me.auth).send(workflow).expect(201);
    });

    it.each<[string, (w: any) => void, RegExp]>([
      [
        'a reference to an output nobody publishes',
        (w) => (w.steps[0].params.left = '{{ trigger.nope }}'),
        /unknown reference/,
      ],
      [
        'a reference to an inherited key',
        (w) => (w.steps[0].params.left = '{{ trigger.constructor }}'),
        /unknown reference/,
      ],
      [
        'a reference to a step of the other branch',
        (w) =>
          (w.steps[0].then[0].params.repository = '{{ backlog_label.labels }}'),
        /unknown reference/,
      ],
      [
        'an unknown node type',
        (w) => (w.steps[0].then[0].type = 'github.delete_repo'),
        /unknown reaction or condition/,
      ],
      [
        'an action used as a reaction',
        (w) => (w.steps[0].then[0].type = 'github.new_issue'),
        /unknown reaction or condition/,
      ],
      [
        'two conditions in a row',
        (w) => w.steps.unshift({ ...w.steps[0], id: 'first' }),
        /last step/,
      ],
      [
        'a nested condition',
        (w) => (w.steps[0].then = [{ ...w.steps[0], id: 'n' }]),
        /nested/,
      ],
      [
        'two empty branches',
        (w) => ((w.steps[0].then = []), (w.steps[0].else = [])),
        /at least one non-empty branch/,
      ],
      ['no steps', (w) => (w.steps = []), /non-empty/],
      [
        'a repository that changes the API path',
        (w) => (w.steps[0].then[0].params.repository = '../../admin'),
        /owner\/name/,
      ],
      [
        'a watched repository that is not owner/name',
        (w) => (w.trigger.params.repository = 'nope'),
        /owner\/name/,
      ],
      [
        'no label to add',
        (w) => (w.steps[0].then[0].params.labels = []),
        /labels must not be empty/,
      ],
      [
        'a text search on a number',
        (w) => (w.steps[0].params.left = 5),
        /contains needs text/,
      ],
    ])('refuses %s', async (_, change, message) => {
      const workflow = exampleWorkflow();
      change(workflow);
      const { body } = await http()
        .post('/workflows')
        .set(me.auth)
        .send(workflow)
        .expect(400);
      expect(JSON.stringify(body.message)).toMatch(message);
    });

    it('refuses unknown or forged fields, and a missing name', async () => {
      await http()
        .post('/workflows')
        .set(me.auth)
        .send({ ...exampleWorkflow(), userId: 'x' })
        .expect(400);
      await http()
        .post('/workflows')
        .set(me.auth)
        .send({ ...exampleWorkflow(), name: '' })
        .expect(400);
      await http()
        .post('/workflows')
        .set(me.auth)
        .send({ ...exampleWorkflow(), name: 'x'.repeat(101) })
        .expect(400);
    });

    it('patches name, state, trigger or steps, each replaced as a whole', async () => {
      const { id } = await create();
      const { trigger } = exampleWorkflow();
      trigger.params.repository = 'o/other';

      await patch(id, { trigger });
      await patch(id, { name: 'Renamed', enabled: false });
      const { body } = await http()
        .get(`/workflows/${id}`)
        .set(me.auth)
        .expect(200);
      expect(body).toMatchObject({ name: 'Renamed', enabled: false });
      expect(body.definition.trigger).toEqual(trigger);
      expect(body.definition.steps).toEqual(exampleWorkflow().steps);
    });

    it('refuses a patch that would leave an invalid workflow, and changes nothing', async () => {
      const { id } = await create();
      // The steps read outputs that the manual trigger does not publish
      await patch(id, { trigger: { type: 'core.manual', params: {} } }, 400);
      await patch(id, { name: null }, 400);
      await patch(id, { enabled: null }, 400);
      await patch(id, { userId: me.id }, 400);
      const { body } = await http().get(`/workflows/${id}`).set(me.auth);
      expect(body.definition.trigger.type).toBe('github.new_issue');
    });

    it('deletes a workflow together with its runs', async () => {
      internet.open('Login bug');
      const { id } = await create();
      await run(id);
      await http().delete(`/workflows/${id}`).set(me.auth).expect(204);
      await http().get(`/workflows/${id}`).set(me.auth).expect(404);
      expect(
        await db().query(
          'SELECT 1 FROM workflow_runs WHERE "workflowId" = $1',
          [id],
        ),
      ).toHaveLength(0);
    });

    it('explains an id that is not a UUID and one that does not exist', async () => {
      const bad = await http().get('/workflows/42').set(me.auth).expect(400);
      expect(bad.body.message).toMatch(/not a UUID/);
      const missing = '00000000-0000-4000-8000-000000000000';
      const gone = await http()
        .get(`/workflows/${missing}`)
        .set(me.auth)
        .expect(404);
      expect(gone.body.message).toContain(missing);
    });
  });

  describe('ownership', () => {
    it('hides a workflow, its runs and its actions from other users', async () => {
      const { id } = await create();
      const other = await users.register();
      const asOther = (req: request.Test) => req.set(other.auth).expect(404);
      await asOther(http().get(`/workflows/${id}`));
      await asOther(http().get(`/workflows/${id}/runs`));
      await asOther(http().post(`/workflows/${id}/run`));
      await asOther(
        http().patch(`/workflows/${id}`).send({ name: 'hijacked' }),
      );
      await asOther(http().delete(`/workflows/${id}`));
      expect((await http().get('/workflows').set(other.auth)).body).toEqual([]);
      // Untouched
      expect(
        (await http().get(`/workflows/${id}`).set(me.auth)).body.name,
      ).toBe(exampleWorkflow().name);
    });
  });

  describe('hooks', () => {
    const tick = (at = new Date()) => app.get(SchedulerService).tick(at);

    // Workflows of earlier tests would also react to the issues opened here
    beforeEach(async () => {
      await db().query('DELETE FROM workflows');
    });

    it('runs the workflows of every user on a new issue, once per issue', async () => {
      const other = await users.register();
      await connect(other);
      const mine = await create();
      const theirs = await create(exampleWorkflow(), other);
      const opened = internet.open('Login bug');

      await tick();
      await tick();

      for (const [user, id] of [
        [me, mine.id],
        [other, theirs.id],
      ] as const) {
        const body = await runs(id, user);
        expect(body).toHaveLength(1);
        expect(body[0].status).toBe('success');
        expect(body[0].eventId).toBe(`issue:${opened.id}`);
      }
      expect(internet.labelled).toHaveLength(2);
      expect(internet.tokensUsed).toEqual(
        expect.arrayContaining([
          'Bearer token-main',
          `Bearer token-${other.id}`,
        ]),
      );
    });

    it('never runs the same issue twice, even in parallel', async () => {
      const { id } = await create();
      internet.open('Login bug');
      const service = app.get(WorkflowsService);
      const now = new Date();
      await Promise.all([
        service.runDue(now),
        service.runDue(now),
        service.runDue(now),
      ]);
      expect(await runs(id)).toHaveLength(1);
      expect(internet.labelled).toHaveLength(1);
    });

    it('identifies the issue, not the time of the tick', async () => {
      const { id } = await create();
      const opened = internet.open('Login bug');
      const now = new Date();
      await tick(now);
      await tick(new Date(now.getTime() + 30_000));
      const body = await runs(id);
      expect(body).toHaveLength(1);
      expect(body[0].eventId).toBe(`issue:${opened.id}`);
    });

    it('handles several new issues, oldest first, each according to its title', async () => {
      const { id } = await create();
      const first = internet.open('First: a bug');
      const second = internet.open('Second: a feature');
      await tick();
      expect(await runs(id)).toHaveLength(2);
      expect(internet.labelled).toEqual([
        { repository: 'o/r', number: first.number, labels: ['bug'] },
        { repository: 'o/r', number: second.number, labels: ['backlog'] },
      ]);
    });

    it('ignores issues that were there before the workflow, and pull requests', async () => {
      internet.open('Old bug', { ageMs: 600_000 });
      const { id } = await create();
      internet.open('A pull request', { pullRequest: true });
      await tick();
      expect(await runs(id)).toEqual([]);
      expect(internet.labelled).toEqual([]);
    });

    it('does not label an issue by itself twice when it is labelled meanwhile', async () => {
      const { id } = await create();
      internet.open('Login bug');
      await tick();
      await tick();
      expect(await runs(id)).toHaveLength(1);
      expect(internet.labelled).toHaveLength(1);
    });

    it('finds again what it missed while GitHub was unreachable', async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const { id } = await create();
      internet.open('Login bug');

      internet.githubStatus = 503;
      await tick();
      expect(await runs(id)).toEqual([]);

      internet.githubStatus = 200;
      await tick();
      expect(await runs(id)).toHaveLength(1);
    });

    it('skips disabled workflows and does not poll for them', async () => {
      const disabled = await create({ ...exampleWorkflow(), enabled: false });
      internet.open('Login bug');
      await tick();
      expect(await runs(disabled.id)).toEqual([]);
      expect(internet.urls.filter((u) => u.includes('/issues'))).toEqual([]);
    });

    it('lets one broken workflow fail without stopping the others', async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const broken = await create();
      const healthy = await create();
      // Corrupt one definition directly: validation cannot protect against that
      await db().query(
        `UPDATE workflows SET definition = '{"trigger":{"type":"gone.node","params":{}},"steps":[]}' WHERE id = $1`,
        [broken.id],
      );
      internet.open('Login bug');
      await tick();
      expect(await runs(healthy.id)).toHaveLength(1);
    });

    it('purges runs older than the retention period, keeping recent ones', async () => {
      internet.open('Login bug');
      const { id } = await create();
      const old = await run(id);
      await db().query(
        `UPDATE workflow_runs SET "createdAt" = now() - interval '31 days' WHERE id = $1`,
        [old.id],
      );
      const recent = await run(id);
      await app.get(WorkflowsService).purgeOldRuns();
      const body = await runs(id);
      expect(body.map((r) => r.id)).toEqual([recent.id]);
    });
  });

  it('serves the icon of a service, publicly', async () => {
    const res = await http().get('/services/github/icon').expect(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['cache-control']).toContain('max-age');
    await http().get('/services/core/icon').expect(404);
  });

  it('describes every node in about.json, with their parameters', async () => {
    const { body } = await http().get('/about.json').expect(200);
    const types = [
      ...body.server.services.flatMap((s: any) => [
        ...s.actions,
        ...s.reactions,
      ]),
      ...body.server.conditions,
    ].map((n: { type: string }) => n.type);
    expect(types.sort()).toEqual([
      'core.compare',
      'core.manual',
      'github.add_labels',
      'github.create_issue',
      'github.new_issue',
    ]);
    const github = body.server.services.find((s: any) => s.name === 'github');
    const newIssue = github.actions.find(
      (a: any) => a.type === 'github.new_issue',
    );
    expect(github).toMatchObject({
      display_name: 'GitHub',
      url: 'https://github.com',
      color: '#3c3c3c',
      icon_url: '/services/github/icon',
    });
    expect(
      body.server.services.find((s: any) => s.name === 'core'),
    ).not.toHaveProperty('display_name');
    expect(newIssue.requiresConnection).toBe(true);
    expect(newIssue.params.repository).toMatchObject({
      type: 'string',
      required: true,
    });
    expect(Object.keys(newIssue.outputs)).toEqual(
      expect.arrayContaining(['title', 'number', 'repository', 'labels']),
    );
    const compare = body.server.conditions[0];
    expect(compare.params.operator.enum).toContain('contains');
  });
});
