// `then` is a branch name in the workflow model, not a promise
/* oxlint-disable unicorn/no-thenable */
import { compare } from '../nodes/core/compare.js';
import type { ActionNode, ReactionNode, Values } from '../nodes/node.js';
import { NodeRegistry } from '../nodes/registry.js';
import type { ServiceInfo } from '../nodes/service.js';
import type { StepDefinition, WorkflowDefinition } from './definition.js';
import { executeWorkflow } from './engine.js';

const testService: ServiceInfo = {
  name: 'test',
  displayName: 'Test',
  description: 'Only for tests',
  url: 'https://example.com',
  healthUrl: 'https://example.com/health',
  color: '#000000',
  icon: '/test/icon.png',
};

const sent: string[] = [];
const published = () => ({ count: 5, text: '{{ trigger.count }}' });

const trigger: ActionNode = {
  kind: 'action',
  id: 'test.start',
  description: 'test trigger',
  params: {},
  outputs: {
    count: { type: 'number', description: '' },
    text: { type: 'string', description: '' },
    absent: { type: 'string', description: 'declared, never published' },
  },
  poll: async () => [],
  sample: async () => published(),
};

const say: ReactionNode = {
  kind: 'reaction',
  id: 'test.say',
  description: 'records its message',
  params: { message: { type: 'string', required: true, description: '' } },
  outputs: { echo: { type: 'string', description: '' } },
  execute: async ({ message }) => {
    sent.push(message as string);
    return { echo: message };
  },
};

const boom: ReactionNode = {
  kind: 'reaction',
  id: 'test.boom',
  description: 'always fails',
  params: {},
  outputs: {},
  execute: async () => {
    throw new Error('service is down');
  },
};

const registry = new NodeRegistry([trigger, say, boom, compare], [testService]);
const run = (steps: StepDefinition[]) =>
  executeWorkflow(
    {
      trigger: { type: 'test.start', params: {} },
      steps,
    } as WorkflowDefinition,
    registry,
    async () => ({ env: () => undefined, fetch }),
    async () => published(),
  );
const step = (
  id: string,
  type: string,
  params: Values = {},
): StepDefinition => ({
  id,
  type,
  params,
});
const statuses = (result: Awaited<ReturnType<typeof run>>) =>
  result.steps.map((s) => `${s.id}:${s.status}`);

beforeEach(() => {
  sent.length = 0;
});

describe('executeWorkflow', () => {
  it('walks the chain in order and hands outputs to later nodes', async () => {
    const result = await run([
      step('a', 'test.say', { message: 'count is {{ trigger.count }}' }),
      step('b', 'test.say', { message: 'again: {{ a.echo }}' }),
    ]);
    expect(result.status).toBe('success');
    expect(statuses(result)).toEqual([
      'trigger:success',
      'a:success',
      'b:success',
    ]);
    expect(sent).toEqual(['count is 5', 'again: count is 5']);
  });

  it('keeps the type of a value that is one whole reference', async () => {
    // greater_than only accepts numbers: a string "5" would fail the run
    const result = await run([
      {
        ...step('check', 'core.compare', {
          left: '{{ trigger.count }}',
          operator: 'greater_than',
          right: 3,
        }),
        then: [step('yes', 'test.say', { message: 'big' })],
        else: [step('no', 'test.say', { message: 'small' })],
      },
    ]);
    expect(result.status).toBe('success');
    expect(result.steps[1].outputs).toEqual({ result: true });
  });

  it.each([
    [true, 'yes', 'big'],
    [false, 'no', 'small'],
  ])('condition %s runs only its own branch', async (_, ran, message) => {
    const result = await run([
      {
        ...step('check', 'core.compare', {
          left: '{{ trigger.count }}',
          operator: _ ? 'equals' : 'not_equals',
          right: 5,
        }),
        then: [step('yes', 'test.say', { message: 'big' })],
        else: [step('no', 'test.say', { message: 'small' })],
      },
    ]);
    expect(statuses(result)).toEqual([
      'trigger:success',
      'check:success',
      `${ran}:success`,
    ]);
    expect(sent).toEqual([message]);
  });

  it('runs a branch of more than four reactions, each reading the previous', async () => {
    const reactions = ['r1', 'r2', 'r3', 'r4', 'r5'].map((id, i, all) =>
      step(id, 'test.say', {
        message: i === 0 ? 'start' : `${id} after {{ ${all[i - 1]}.echo }}`,
      }),
    );
    const result = await run([
      {
        ...step('check', 'core.compare', {
          left: true,
          operator: 'equals',
          right: true,
        }),
        then: reactions,
        else: [step('other', 'test.say', { message: 'unused' })],
      },
    ]);
    expect(result.status).toBe('success');
    expect(sent).toHaveLength(5);
    expect(sent.at(-1)).toBe('r5 after r4 after r3 after r2 after start');
  });

  it('stops at the first failure and keeps what was already done', async () => {
    const result = await run([
      step('first', 'test.say', { message: 'done' }),
      step('broken', 'test.boom'),
      step('never', 'test.say', { message: 'unreachable' }),
    ]);
    expect(result.status).toBe('failed');
    expect(statuses(result)).toEqual([
      'trigger:success',
      'first:success',
      'broken:failed',
    ]);
    expect(result.steps.at(-1)?.error).toBe('service is down');
    // No rollback: the first reaction really happened, the last never did
    expect(sent).toEqual(['done']);
  });

  it('fails deterministically on a value that was declared but not published', async () => {
    const result = await run([
      step('uses_it', 'test.say', { message: 'x {{ trigger.absent }}' }),
    ]);
    expect(result.status).toBe('failed');
    expect(result.steps.at(-1)).toMatchObject({
      id: 'uses_it',
      status: 'failed',
      error: 'Missing value trigger.absent',
    });
    expect(sent).toEqual([]);
  });

  it('substitutes data only: published text is never read as a reference', async () => {
    const result = await run([
      step('leak', 'test.say', { message: '{{ trigger.text }}' }),
    ]);
    expect(result.status).toBe('success');
    expect(sent).toEqual(['{{ trigger.count }}']);
  });

  it('fails a node whose params do not fit its declaration', async () => {
    const result = await run([step('bad', 'test.say', { message: 42 })]);
    expect(result.steps.at(-1)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/message.*string/),
    });
  });

  it('fails on a node type that is no longer registered', async () => {
    const result = await run([step('gone', 'removed.node')]);
    expect(result.steps.at(-1)?.error).toBe('Unknown node type "removed.node"');
  });

  it('fails when the context of a node cannot be built (e.g. no token)', async () => {
    const result = await executeWorkflow(
      {
        trigger: { type: 'test.start', params: {} },
        steps: [step('a', 'test.say', { message: 'x' })],
      },
      registry,
      async (node) => {
        if (node.id === 'test.say') throw new Error('No token on your account');
        return { env: () => undefined, fetch };
      },
      async () => published(),
    );
    expect(result.status).toBe('failed');
    expect(result.steps.at(-1)?.error).toBe('No token on your account');
    expect(sent).toEqual([]);
  });

  it('lets a branch be empty or absent: the workflow then simply ends', async () => {
    const check = (operator: string) => ({
      ...step('check', 'core.compare', {
        left: '{{ trigger.count }}',
        operator,
        right: 5,
      }),
      then: [step('yes', 'test.say', { message: 'matched' })],
    });
    // No `else` at all, and the condition is false
    const idle = await run([check('not_equals')]);
    expect(statuses(idle)).toEqual(['trigger:success', 'check:success']);
    expect(sent).toEqual([]);
    // The branch that exists still runs
    expect(statuses(await run([check('equals')]))).toContain('yes:success');
    expect(sent).toEqual(['matched']);
  });

  it('records a failing trigger and runs nothing', async () => {
    const result = await executeWorkflow(
      {
        trigger: { type: 'test.start', params: {} },
        steps: [step('a', 'test.say', { message: 'x' })],
      },
      registry,
      async () => ({ env: () => undefined, fetch }),
      async () => {
        throw new Error('No issue to run on');
      },
    );
    expect(result.status).toBe('failed');
    expect(result.steps).toEqual([
      {
        id: 'trigger',
        type: 'test.start',
        status: 'failed',
        error: 'No issue to run on',
      },
    ]);
    expect(sent).toEqual([]);
  });

  it('refuses an action used as a step', async () => {
    const result = await run([step('again', 'test.start')]);
    expect(result.steps.at(-1)?.error).toMatch(/can only start a workflow/);
  });

  it('refuses to read an inherited key such as constructor', async () => {
    const result = await run([
      step('leak', 'test.say', { message: '{{ trigger.constructor }}' }),
    ]);
    expect(result.status).toBe('failed');
    expect(result.steps.at(-1)?.error).toBe(
      'Missing value trigger.constructor',
    );
    expect(sent).toEqual([]);
  });
});
