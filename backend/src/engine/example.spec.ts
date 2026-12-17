import { readFileSync } from 'node:fs';
import { FakeInternet } from '../../test/support.js';
import { NODE_TYPES, SERVICES } from '../nodes/index.js';
import type { ActionNode } from '../nodes/node.js';
import { NodeRegistry } from '../nodes/registry.js';
import type { WorkflowDefinition } from './definition.js';
import { executeWorkflow } from './engine.js';
import { withDefaults } from './params.js';
import { validateDefinition } from './validate.js';

/**
 * The example workflow, with the real nodes and an in-memory GitHub: what the
 * hook and the engine do for a new issue, without a database.
 */
const registry = new NodeRegistry(NODE_TYPES, SERVICES);
const github = new FakeInternet();
const load = (): WorkflowDefinition =>
  JSON.parse(
    readFileSync('examples/label-bug-issues.json', 'utf8').replaceAll(
      'OWNER/REPO',
      'o/r',
    ),
  );
const context = async () => ({
  env: () => undefined,
  fetch: github.fetch as typeof fetch,
  token: 'ghp_x',
});

/** What the scheduler does for one tick. */
async function tick(definition: WorkflowDefinition, since: Date) {
  const action = registry.get(definition.trigger.type) as ActionNode;
  const events = await action.poll(
    withDefaults(action, definition.trigger.params),
    await context(),
    since,
  );
  return Promise.all(
    events.map((event) =>
      executeWorkflow(definition, registry, context, async () => event.outputs),
    ),
  );
}

beforeEach(() => github.reset());

describe('label-bug-issues example', () => {
  const since = new Date(Date.now() - 60_000);

  it('is a valid workflow', () => {
    expect(validateDefinition(load(), registry)).toEqual([]);
  });

  it.each([
    ['Login bug on Safari', 'bug'],
    ['Add a dark mode', 'backlog'],
  ])('labels the issue "%s" with %s', async (title, label) => {
    const opened = github.open(title);
    const [result] = await tick(load(), since);

    expect(result.status).toBe('success');
    expect(opened.labels).toEqual([label]);
    expect(github.labelled).toEqual([
      { repository: 'o/r', number: opened.number, labels: [label] },
    ]);
  });

  it('does nothing for an issue that matches nothing when the else branch is removed', async () => {
    const definition = load();
    delete definition.steps[0].else;
    expect(validateDefinition(definition, registry)).toEqual([]);

    const opened = github.open('Add a dark mode');
    const [result] = await tick(definition, since);
    expect(result.status).toBe('success');
    expect(result.steps.map((s) => s.id)).toEqual(['trigger', 'is_bug']);
    expect(opened.labels).toEqual([]);
  });

  it('keeps the labels the issue already had', async () => {
    const opened = github.open('Login bug');
    opened.labels.push('help wanted');
    await tick(load(), since);
    expect(opened.labels).toEqual(['help wanted', 'bug']);
  });

  it('reports a label GitHub refuses as a failed step, after the trigger and the condition', async () => {
    github.open('Login bug');
    github.labelsStatus = 403;
    const [result] = await tick(load(), since);
    expect(result.status).toBe('failed');
    expect(result.steps.map((s) => `${s.id}:${s.status}`)).toEqual([
      'trigger:success',
      'is_bug:success',
      'bug_label:failed',
    ]);
  });

  it('only sees issues created after the workflow', async () => {
    github.open('Old bug', { ageMs: 600_000 });
    expect(await tick(load(), since)).toEqual([]);
  });
});
