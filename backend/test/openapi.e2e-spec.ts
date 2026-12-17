import { readFileSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Ajv } from 'ajv';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/setup.js';

/** Fails when the server and its OpenAPI description disagree. Needs PostgreSQL. */
describe('OpenAPI contract (e2e)', () => {
  let app: INestApplication;
  let document: any;
  const covered = new Set<string>();

  beforeAll(async () => {
    // No network: external calls fail, which is a valid (failed) run
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    document = structuredClone(setupApp(app));
    // Undocumented properties are a disagreement too
    for (const schema of Object.values<any>(document.components.schemas)) {
      if (schema.properties) schema.additionalProperties = false;
    }
    await app.init();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  const validate = (schema: object, data: unknown) => {
    const ajv = new Ajv({ strict: false, validateFormats: false });
    const check = ajv.compile({ ...schema, components: document.components });
    expect(check(data) ? [] : check.errors).toEqual([]);
  };

  /** Calls a documented operation and checks status and body against it. */
  const call = async (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    status: number,
    { id, token, body }: { id?: string; token?: string; body?: object } = {},
  ) => {
    const operation = document.paths[path]?.[method];
    expect(operation, `${method} ${path} is documented`).toBeDefined();

    let req = request(app.getHttpServer())[method](
      path.replace(/\{\w+\}/, id ?? ''),
    );
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    if (body) req = req.send(body);
    const res = await req;

    expect(res.status, `${method} ${path}`).toBe(status);
    const response = operation.responses[status];
    expect(response, `${method} ${path} documents ${status}`).toBeDefined();
    const schema = response.content?.['application/json']?.schema;
    if (schema) validate(schema, res.body);
    else if (!response.content) expect(res.body).toEqual({});

    if (body && status < 300) {
      validate(operation.requestBody.content['application/json'].schema, body);
    }
    covered.add(`${method} ${path} ${status}`);
    return res.body;
  };

  it('matches every documented response', async () => {
    const user = {
      email: `${crypto.randomUUID()}@test.dev`,
      password: 'password123',
    };
    await call('post', '/auth/register', 400, { body: {} });
    const token = (await call('post', '/auth/register', 201, { body: user }))
      .accessToken;
    await call('post', '/auth/register', 409, { body: user });
    await call('post', '/auth/login', 200, { body: user });
    await call('post', '/auth/login', 400, { body: {} });
    await call('post', '/auth/login', 401, {
      body: { ...user, password: 'wrong' },
    });
    await call('get', '/auth/me', 200, { token });
    await call('get', '/auth/me', 401);
    await call('get', '/about.json', 200);
    await call('get', '/services/{name}/icon', 200, { id: 'github' });
    await call('get', '/services/{name}/icon', 404, { id: 'unknown' });
    await call('get', '/health', 200);
    vi.spyOn(app.get(DataSource), 'query').mockRejectedValueOnce(new Error());
    await call('get', '/health', 503);

    const workflow = JSON.parse(
      readFileSync('examples/label-bug-issues.json', 'utf8'),
    );
    const unknown = crypto.randomUUID();
    await call('post', '/workflows', 400, { token, body: {} });
    await call('post', '/workflows', 401);
    const { id } = await call('post', '/workflows', 201, {
      token,
      body: workflow,
    });
    await call('get', '/workflows', 200, { token });
    await call('get', '/workflows', 401);

    await call('get', '/connections', 200, { token });
    await call('get', '/connections', 401);
    const service = '/connections/{service}';
    const secret = { token: 'ghp_x' };
    await call('put', service, 204, { token, id: 'github', body: secret });
    await call('put', service, 400, { token, id: 'github', body: {} });
    await call('put', service, 401, { id: 'github' });
    await call('put', service, 404, { token, id: 'nope', body: secret });
    await call('delete', service, 401, { id: 'github' });
    await call('delete', service, 204, { token, id: 'github' });
    await call('delete', service, 404, { token, id: 'github' });

    for (const [method, path, ok, body] of [
      ['get', '/workflows/{id}', 200],
      ['patch', '/workflows/{id}', 200, { name: 'New name' }],
      ['post', '/workflows/{id}/run', 200],
      ['get', '/workflows/{id}/runs', 200],
      ['delete', '/workflows/{id}', 204],
    ] as const) {
      await call(method, path, 401, { id });
      await call(method, path, 400, {
        token,
        id: 'not-a-uuid',
        body,
      });
      await call(method, path, 404, { token, id: unknown, body });
      await call(method, path, ok, { token, id, body });
    }

    const off = await call('post', '/workflows', 201, {
      token,
      body: { ...workflow, enabled: false },
    });
    await call('post', '/workflows/{id}/run', 409, { token, id: off.id });

    await call('get', '/account/export', 200, { token });
    await call('get', '/account/export', 401);
    await call('delete', '/account', 401);
    await call('delete', '/account', 400, { token, body: {} });
    await call('delete', '/account', 403, {
      token,
      body: { password: 'wrong' },
    });
    await call('delete', '/account', 204, {
      token,
      body: { password: user.password },
    });
  });

  it('covers every documented response', () => {
    const documented = Object.entries<any>(document.paths).flatMap(
      ([path, operations]) =>
        Object.entries<any>(operations).flatMap(([method, operation]) =>
          Object.keys(operation.responses).map(
            (status) => `${method} ${path} ${status}`,
          ),
        ),
    );
    expect([...covered].sort()).toEqual(documented.sort());
  });
});
