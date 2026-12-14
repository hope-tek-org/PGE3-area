import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { PASSWORD, TestUsers, createApp, exampleWorkflow } from './support.js';

/** Needs PostgreSQL. Authentication from registration to account deletion. */
describe('Authentication (e2e)', () => {
  let app: INestApplication;
  let users: TestUsers;
  const http = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const credentials = () => ({
    email: `${crypto.randomUUID()}@test.dev`,
    password: PASSWORD,
  });
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const rows = (table: string, column: string, value: string) =>
    db().query(`SELECT 1 FROM ${table} WHERE "${column}" = $1`, [value]);

  beforeAll(async () => {
    app = await createApp();
    users = new TestUsers(app);
  });

  afterAll(async () => {
    await users.cleanup();
    await app.close();
  });

  describe('registration', () => {
    it('returns a token that identifies the new account', async () => {
      const body = credentials();
      const { body: token } = await http()
        .post('/auth/register')
        .send(body)
        .expect(201);
      const me = await http()
        .get('/auth/me')
        .set(bearer(token.accessToken))
        .expect(200);
      expect(me.body).toEqual({ id: expect.any(String), email: body.email });
      await http()
        .delete('/account')
        .set(bearer(token.accessToken))
        .send({ password: PASSWORD });
    });

    it('stores an argon2 hash, never the password', async () => {
      const user = await users.register();
      const [row] = await db().query(
        'SELECT "passwordHash" FROM users WHERE id = $1',
        [user.id],
      );
      expect(row.passwordHash).toMatch(/^\$argon2/);
      expect(row.passwordHash).not.toContain(PASSWORD);
    });

    it('treats the email as case and space insensitive', async () => {
      const email = `${crypto.randomUUID()}@test.dev`;
      const user = await users.register(`  ${email.toUpperCase()} `);
      expect((await http().get('/auth/me').set(user.auth)).body.email).toBe(
        email,
      );
      await http()
        .post('/auth/register')
        .send({ email, password: PASSWORD })
        .expect(409);
    });

    it.each<[string, object]>([
      ['no body', {}],
      ['an invalid email', { email: 'nope', password: PASSWORD }],
      ['a short password', { email: 'a@test.dev', password: '1234567' }],
      [
        'a very long password',
        { email: 'a@test.dev', password: 'x'.repeat(129) },
      ],
      [
        'an unknown field',
        { email: 'a@test.dev', password: PASSWORD, isAdmin: true },
      ],
    ])('refuses %s', async (_, body) => {
      await http().post('/auth/register').send(body).expect(400);
    });

    it('answers 409 for a taken email, without creating a second row', async () => {
      const user = await users.register();
      await http()
        .post('/auth/register')
        .send({ email: user.email, password: 'another-password' })
        .expect(409);
      const [{ count }] = await db().query(
        'SELECT count(*)::int AS count FROM users WHERE email = $1',
        [user.email],
      );
      expect(count).toBe(1);
    });
  });

  describe('login', () => {
    it('accepts the right password, whatever the email case', async () => {
      const user = await users.register();
      const { body } = await http()
        .post('/auth/login')
        .send({ email: user.email.toUpperCase(), password: PASSWORD })
        .expect(200);
      await http().get('/auth/me').set(bearer(body.accessToken)).expect(200);
    });

    it('does not reveal whether the email exists', async () => {
      const user = await users.register();
      const wrongPassword = await http()
        .post('/auth/login')
        .send({ email: user.email, password: 'wrong-password' })
        .expect(401);
      const unknownEmail = await http()
        .post('/auth/login')
        .send(credentials())
        .expect(401);
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });

    it('refuses a malformed body', async () => {
      await http().post('/auth/login').send({}).expect(400);
      await http()
        .post('/auth/login')
        .send({ email: 'a@test.dev', password: 'x', extra: 1 })
        .expect(400);
    });
  });

  describe('tokens', () => {
    const sign = (payload: object, jwt = app.get(JwtService), options = {}) =>
      jwt.sign(payload, options);

    it('rejects a missing, malformed or garbage Authorization header', async () => {
      await http().get('/auth/me').expect(401);
      await http()
        .get('/auth/me')
        .set('Authorization', 'Token abc')
        .expect(401);
      await http().get('/auth/me').set('Authorization', 'Bearer').expect(401);
      await http()
        .get('/auth/me')
        .set('Authorization', 'Bearer a b')
        .expect(401);
      await http().get('/auth/me').set(bearer('not.a.jwt')).expect(401);
    });

    it('rejects a token signed with another secret', async () => {
      const user = await users.register();
      const forged = sign(
        { sub: user.id, email: user.email },
        new JwtService({ secret: 'not-the-server-secret' }),
      );
      await http().get('/auth/me').set(bearer(forged)).expect(401);
    });

    it('rejects an expired token', async () => {
      const user = await users.register();
      const expired = sign({ sub: user.id, email: user.email }, undefined, {
        expiresIn: -10,
      });
      const { body } = await http()
        .get('/auth/me')
        .set(bearer(expired))
        .expect(401);
      expect(body.message).toMatch(/expired/);
    });

    it('rejects an unsigned token (alg none)', async () => {
      const user = await users.register();
      const part = (data: object) =>
        Buffer.from(JSON.stringify(data)).toString('base64url');
      const unsigned = `${part({ alg: 'none', typ: 'JWT' })}.${part({
        sub: user.id,
        email: user.email,
      })}.`;
      await http().get('/auth/me').set(bearer(unsigned)).expect(401);
    });

    it('rejects a payload altered after signing', async () => {
      const [a, b] = [await users.register(), await users.register()];
      const [header, , signature] = a.auth.Authorization.slice(7).split('.');
      const payload = Buffer.from(
        JSON.stringify({ sub: b.id, email: b.email }),
      ).toString('base64url');
      await http()
        .get('/auth/me')
        .set(bearer(`${header}.${payload}.${signature}`))
        .expect(401);
    });

    it('rejects a valid signature for an account that does not exist', async () => {
      const ghost = sign({ sub: crypto.randomUUID(), email: 'ghost@test.dev' });
      const { body } = await http()
        .get('/workflows')
        .set(bearer(ghost))
        .expect(401);
      expect(body.message).toMatch(/no longer exists/);
    });

    it('protects every private route', async () => {
      const routes = [
        ['get', '/auth/me'],
        ['get', '/workflows'],
        ['post', '/workflows'],
        ['get', '/connections'],
        ['put', '/connections/github'],
        ['get', '/account/export'],
        ['delete', '/account'],
      ] as const;
      for (const [method, path] of routes) {
        await http()[method](path).expect(401);
      }
    });

    it('leaves the public routes open', async () => {
      await http().get('/about.json').expect(200);
      await http()
        .get('/health')
        .expect((res) => {
          expect([200, 503]).toContain(res.status);
        });
    });
  });

  describe('account deletion', () => {
    it("removes the account and everything it owns, and nobody else's", async () => {
      const victim = await users.register();
      const bystander = await users.register();
      for (const user of [victim, bystander]) {
        await http()
          .put('/connections/github')
          .set(user.auth)
          .send({ token: `token-of-${user.id}` })
          .expect(204);
        await http()
          .post('/workflows')
          .set(user.auth)
          .send(exampleWorkflow())
          .expect(201);
      }
      const [workflow] = (await http().get('/workflows').set(victim.auth)).body;
      await db().query(
        `INSERT INTO workflow_runs ("workflowId", "eventId", status)
         VALUES ($1, 'e1', 'success')`,
        [workflow.id],
      );

      // Export first: what the user is about to lose
      const exported = await http()
        .get('/account/export')
        .set(victim.auth)
        .expect(200);
      expect(exported.body.account.email).toBe(victim.email);
      expect(exported.body.workflows).toHaveLength(1);
      expect(exported.body.runs).toHaveLength(1);
      expect(exported.body.connections).toEqual([
        { service: 'github', createdAt: expect.any(String) },
      ]);
      expect(JSON.stringify(exported.body)).not.toMatch(/token-of|argon2/);

      // A wrong password or no password deletes nothing
      await http()
        .delete('/account')
        .set(victim.auth)
        .send({ password: 'wrong-password' })
        .expect(403);
      await http().delete('/account').set(victim.auth).expect(400);
      expect(await rows('users', 'id', victim.id)).toHaveLength(1);

      await http()
        .delete('/account')
        .set(victim.auth)
        .send({ password: victim.password })
        .expect(204);

      // Nothing is left in any table
      expect(await rows('users', 'id', victim.id)).toHaveLength(0);
      expect(await rows('connections', 'userId', victim.id)).toHaveLength(0);
      expect(await rows('workflows', 'userId', victim.id)).toHaveLength(0);
      expect(
        await rows('workflow_runs', 'workflowId', workflow.id),
      ).toHaveLength(0);

      // The old token and the old credentials are dead
      await http().get('/auth/me').set(victim.auth).expect(401);
      await http().get('/account/export').set(victim.auth).expect(401);
      await http()
        .post('/auth/login')
        .send({ email: victim.email, password: victim.password })
        .expect(401);

      // Other accounts are untouched
      await http().get('/auth/me').set(bystander.auth).expect(200);
      expect(await rows('connections', 'userId', bystander.id)).toHaveLength(1);
      expect(await rows('workflows', 'userId', bystander.id)).toHaveLength(1);

      // The email is free again, for a new and distinct account
      const again = await http()
        .post('/auth/register')
        .send({ email: victim.email, password: PASSWORD })
        .expect(201);
      const me = await http()
        .get('/auth/me')
        .set(bearer(again.body.accessToken))
        .expect(200);
      expect(me.body.id).not.toBe(victim.id);
      await http().get('/workflows').set(victim.auth).expect(401);
      await http()
        .delete('/account')
        .set(bearer(again.body.accessToken))
        .send({ password: PASSWORD })
        .expect(204);
    });
  });
});
