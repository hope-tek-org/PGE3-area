import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  FakeInternet,
  TestUsers,
  createApp,
  exampleWorkflow,
  type TestUser,
} from './support.js';

/** Needs PostgreSQL. Delegated third-party tokens: storage, isolation, use. */
describe('Connections (e2e)', () => {
  let app: INestApplication;
  let users: TestUsers;
  let alice: TestUser;
  let bob: TestUser;
  const internet = new FakeInternet();
  const http = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const save = (user: TestUser, token: string, service = 'github') =>
    http().put(`/connections/${service}`).set(user.auth).send({ token });
  const stored = async (user: TestUser): Promise<string> =>
    (
      await db().query(
        'SELECT "encryptedToken" FROM connections WHERE "userId" = $1',
        [user.id],
      )
    )[0]?.encryptedToken;
  const runWorkflow = async (user: TestUser) => {
    const { body } = await http()
      .post('/workflows')
      .set(user.auth)
      .send(exampleWorkflow())
      .expect(201);
    return (
      await http().post(`/workflows/${body.id}/run`).set(user.auth).expect(200)
    ).body;
  };

  beforeAll(async () => {
    vi.stubGlobal('fetch', internet.fetch);
    app = await createApp();
    users = new TestUsers(app);
  });

  afterAll(async () => {
    await users.cleanup();
    vi.unstubAllGlobals();
    await app.close();
  });

  beforeEach(async () => {
    internet.reset();
    // Something for "run now" to run on
    internet.open('Login bug');
    [alice, bob] = [await users.register(), await users.register()];
  });

  it('starts empty, then lists the service without its token', async () => {
    expect((await http().get('/connections').set(alice.auth)).body).toEqual([]);
    await save(alice, 'ghp_alice').expect(204);
    const { body } = await http()
      .get('/connections')
      .set(alice.auth)
      .expect(200);
    expect(body).toEqual([
      { service: 'github', createdAt: expect.any(String) },
    ]);
    expect(JSON.stringify(body)).not.toContain('ghp_alice');
  });

  it('keeps one token per service: saving again replaces it', async () => {
    await save(alice, 'ghp_first').expect(204);
    await save(alice, 'ghp_second').expect(204);
    expect(
      (await http().get('/connections').set(alice.auth)).body,
    ).toHaveLength(1);

    await runWorkflow(alice);
    expect(internet.tokensUsed).toEqual(['Bearer ghp_second']);
  });

  it('removes a token, and the next run says so instead of calling GitHub', async () => {
    await save(alice, 'ghp_alice').expect(204);
    await http().delete('/connections/github').set(alice.auth).expect(204);
    await http().delete('/connections/github').set(alice.auth).expect(404);
    expect((await http().get('/connections').set(alice.auth)).body).toEqual([]);

    const run = await runWorkflow(alice);
    expect(run.status).toBe('failed');
    expect(run.steps.at(-1).error).toMatch(
      /No github token.*PUT \/connections\/github/,
    );
    expect(internet.githubAuthorizations).toEqual([]);
  });

  it('refuses a service that takes no token, and lists those that do', async () => {
    const { body } = await save(alice, 'x', 'core').expect(404);
    expect(body.message).toMatch(/Services that do: github/);
    await save(alice, 'x', 'unknown').expect(404);
  });

  it.each([
    ['empty body', {}],
    ['a token with spaces', { token: 'ghp abc' }],
    ['a token with a newline', { token: 'ghp\nabc' }],
    ['a 501 character token', { token: 'a'.repeat(501) }],
    ['an unknown field', { token: 'ghp_x', admin: true }],
    ['a non string token', { token: 123 }],
  ])('refuses %s', async (_, body) => {
    await http()
      .put('/connections/github')
      .set(alice.auth)
      .send(body)
      .expect(400);
    expect((await http().get('/connections').set(alice.auth)).body).toEqual([]);
  });

  describe('encryption at rest', () => {
    it('stores ciphertext, different every time and for every user', async () => {
      await save(alice, 'ghp_same').expect(204);
      await save(bob, 'ghp_same').expect(204);
      const [a, b] = [await stored(alice), await stored(bob)];
      expect(a).not.toContain('ghp_same');
      expect(Buffer.from(a, 'base64').toString('latin1')).not.toContain(
        'ghp_same',
      );
      expect(a).not.toBe(b);
      await save(alice, 'ghp_same').expect(204);
      expect(await stored(alice)).not.toBe(a);
    });

    it('detects a ciphertext altered in the database and refuses to use it', async () => {
      await save(alice, 'ghp_alice').expect(204);
      const raw = Buffer.from(await stored(alice), 'base64');
      raw[raw.length - 1] ^= 0x01;
      await db().query(
        'UPDATE connections SET "encryptedToken" = $1 WHERE "userId" = $2',
        [raw.toString('base64'), alice.id],
      );

      const run = await runWorkflow(alice);
      expect(run.status).toBe('failed');
      expect(internet.githubAuthorizations).toEqual([]);
      expect(JSON.stringify(run)).not.toContain('ghp_alice');
    });

    it('refuses a ciphertext copied from another user', async () => {
      await save(alice, 'ghp_alice').expect(204);
      await save(bob, 'ghp_bob').expect(204);
      await db().query(
        `UPDATE connections SET "encryptedToken" = $1 WHERE "userId" = $2`,
        [await stored(alice), bob.id],
      );

      const run = await runWorkflow(bob);
      expect(run.status).toBe('failed');
      // Bob never acts with Alice's token
      expect(internet.githubAuthorizations).toEqual([]);
    });
  });

  describe('use by workflows', () => {
    it("acts with the token of the workflow's owner only", async () => {
      const first = await runWorkflow(bob);
      expect(first.steps.at(-1).error).toMatch(
        /No github token on your account/,
      );
      expect(internet.githubAuthorizations).toEqual([]);

      await save(alice, 'ghp_alice').expect(204);
      await save(bob, 'ghp_bob').expect(204);
      expect((await runWorkflow(bob)).status).toBe('success');
      expect((await runWorkflow(alice)).status).toBe('success');
      expect(internet.tokensUsed).toEqual([
        'Bearer ghp_bob',
        'Bearer ghp_alice',
      ]);
    });

    it('never writes a token in a run record, an export or a log', async () => {
      const written: string[] = [];
      const capture = (chunk: unknown) => {
        written.push(String(chunk));
        return true;
      };
      vi.spyOn(process.stdout, 'write').mockImplementation(capture);
      vi.spyOn(process.stderr, 'write').mockImplementation(capture);

      await save(alice, 'ghp_never_visible').expect(204);
      const ok = await runWorkflow(alice);
      internet.githubStatus = 401;
      const failed = await runWorkflow(alice);
      const exported = await http().get('/account/export').set(alice.auth);
      vi.restoreAllMocks();

      expect([ok.status, failed.status]).toEqual(['success', 'failed']);
      expect(
        JSON.stringify([ok, failed, exported.body]) + written.join(''),
      ).not.toContain('ghp_never_visible');
    });
  });
});
