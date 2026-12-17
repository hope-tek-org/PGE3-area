import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { WorkflowsController } from './workflows.controller.js';
import { WorkflowsService } from './workflows.service.js';

const ID = '3f2b8c1e-9a4d-4e7b-8f6a-1c2d3e4f5a6b';
const VALID = {
  name: 'Echo',
  trigger: { type: 'core.manual', params: {} },
  steps: [],
};

/** HTTP layer only: routes, status codes and input checks. */
describe('WorkflowsController', () => {
  const service = {
    create: vi.fn(async () => ({})),
    findAll: vi.fn(async () => []),
    findOne: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    remove: vi.fn(async () => {}),
    runNow: vi.fn(async () => ({})),
    findRuns: vi.fn(async () => []),
  };
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkflowsController],
      providers: [{ provide: WorkflowsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = { id: 'alice' };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => vi.clearAllMocks());
  afterAll(() => app.close());

  it('passes the logged in user to the service on every route', async () => {
    await http().post('/workflows').send(VALID).expect(201);
    await http().get('/workflows').expect(200);
    await http().get(`/workflows/${ID}`).expect(200);
    await http().patch(`/workflows/${ID}`).send({ name: 'New' }).expect(200);
    await http().delete(`/workflows/${ID}`).expect(204);
    await http().post(`/workflows/${ID}/run`).expect(200);
    await http().get(`/workflows/${ID}/runs`).expect(200);

    expect(service.create).toHaveBeenCalledWith('alice', VALID);
    expect(service.findAll).toHaveBeenCalledWith('alice');
    expect(service.findOne).toHaveBeenCalledWith('alice', ID);
    expect(service.update).toHaveBeenCalledWith('alice', ID, { name: 'New' });
    expect(service.remove).toHaveBeenCalledWith('alice', ID);
    expect(service.runNow).toHaveBeenCalledWith('alice', ID);
    expect(service.findRuns).toHaveBeenCalledWith('alice', ID);
  });

  it('rejects an id that is not a UUID', async () => {
    const { body } = await http().get('/workflows/42').expect(400);
    expect(body.message).toContain('not a UUID');
    expect(service.findOne).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing name', { ...VALID, name: undefined }],
    ['an empty name', { ...VALID, name: '' }],
    ['a name that is too long', { ...VALID, name: 'x'.repeat(101) }],
    ['a non boolean enabled', { ...VALID, enabled: 'yes' }],
    ['a null enabled', { ...VALID, enabled: null }],
    ['a trigger that is not an object', { ...VALID, trigger: 'now' }],
    ['steps that are not a list', { ...VALID, steps: {} }],
    ['an unknown field', { ...VALID, userId: 'bob' }],
  ])('refuses to create with %s', async (_, sent) => {
    await http().post('/workflows').send(sent).expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('refuses a null or unknown field in an update', async () => {
    await http().patch(`/workflows/${ID}`).send({ name: null }).expect(400);
    await http().patch(`/workflows/${ID}`).send({ userId: 'x' }).expect(400);
    expect(service.update).not.toHaveBeenCalled();
  });
});
