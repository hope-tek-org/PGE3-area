// `then` is a branch name in the workflow model, not a promise
/* oxlint-disable unicorn/no-thenable */
import { readFileSync } from 'node:fs';
import { NODE_TYPES, SERVICES } from '../nodes/index.js';
import { NodeRegistry } from '../nodes/registry.js';
import { validateDefinition } from './validate.js';

const registry = new NodeRegistry(NODE_TYPES, SERVICES);
const example = () =>
  JSON.parse(readFileSync('examples/label-bug-issues.json', 'utf8')) as any;
const errors = (change: (w: any) => void) => {
  const workflow = example();
  change(workflow);
  return validateDefinition(workflow, registry).join('\n');
};

describe('validateDefinition', () => {
  it('accepts the example', () => {
    expect(errors(() => {})).toBe('');
  });

  it('accepts a workflow without condition', () => {
    expect(errors((w) => (w.steps = w.steps[0].then))).toBe('');
  });

  it.each([
    ['an empty else', (w: any) => (w.steps[0].else = [])],
    ['no else at all', (w: any) => delete w.steps[0].else],
    ['an empty then', (w: any) => (w.steps[0].then = [])],
  ])('accepts a condition with %s: "do nothing" is a branch', (_, change) => {
    expect(errors(change)).toBe('');
  });

  it.each<[string, (w: any) => void, RegExp]>([
    ['unknown action', (w) => (w.trigger.type = 'x.y'), /unknown action/],
    [
      'a repository that is not owner/name',
      (w) => (w.trigger.params.repository = 'nope'),
      /owner\/name/,
    ],
    [
      'missing param',
      (w) => delete w.trigger.params.repository,
      /missing param "repository"/,
    ],
    [
      'inherited key as param',
      (w) => (w.trigger.params.constructor = 'x'),
      /unknown param/,
    ],
    [
      'undeclared key',
      (w) => (w.steps[0].params.left = '{{ trigger.nope }}'),
      /unknown reference/,
    ],
    [
      'inherited key as reference',
      (w) => (w.steps[0].params.left = '{{ trigger.constructor }}'),
      /unknown reference/,
    ],
    [
      'contains on a number',
      (w) => (w.steps[0].params.left = 5),
      /contains needs text/,
    ],
    [
      'an empty text to look for',
      (w) => (w.steps[0].params.right = ''),
      /non-empty text/,
    ],
    [
      'a label list that is empty',
      (w) => (w.steps[0].then[0].params.labels = []),
      /labels must not be empty/,
    ],
    [
      'a reference to a later output',
      (w) => (w.steps[0].then[0].params.repository = '{{ backlog.labels }}'),
      /unknown reference/,
    ],
    [
      'malformed reference',
      (w) => (w.steps[0].params.left = '{{ 1+1 }}'),
      /malformed/,
    ],
    [
      'type mismatch',
      (w) => (w.steps[0].then[0].params.issue_number = '{{ trigger.title }}'),
      /does not fit/,
    ],
    [
      'other branch output',
      (w) => (w.steps[0].else[0].params.labels = '{{ bug_label.labels }}'),
      /unknown reference/,
    ],
    [
      'step after condition',
      (w) => w.steps.push({ ...w.steps[0].then[0], id: 'z' }),
      /last step/,
    ],
    [
      'nested condition',
      (w) => (w.steps[0].then = [{ ...w.steps[0], id: 'n' }]),
      /nested/,
    ],
    [
      'two empty branches',
      (w) => ((w.steps[0].then = []), (w.steps[0].else = [])),
      /at least one non-empty branch/,
    ],
    [
      'a branch that is not a list',
      (w) => (w.steps[0].else = 'x'),
      /must be a list/,
    ],
    ['duplicate id', (w) => (w.steps[0].else[0].id = 'bug_label'), /unique/],
    [
      'path injection',
      (w) => (w.steps[0].then[0].params.repository = 'a/..'),
      /owner\/name/,
    ],
  ])('rejects: %s', (_, change, message) => {
    expect(errors(change)).toMatch(message);
  });
});
