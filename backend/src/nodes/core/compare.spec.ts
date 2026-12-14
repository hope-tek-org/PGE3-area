import { compare } from './compare.js';

const run = (left: unknown, operator: string, right: unknown) =>
  compare.execute({ left, operator, right }, {} as never);

describe('core.compare', () => {
  it.each([
    ['Login bug on Safari', 'contains', 'bug', true],
    ['BUG: crash', 'contains', 'bug', true],
    ['Add a feature', 'contains', 'bug', false],
    ['debugging guide', 'contains', 'bug', true],
    ['Add a feature', 'not_contains', 'bug', true],
    ['Login bug', 'not_contains', 'bug', false],
  ])('%j %s %j is %s', async (left, operator, right, expected) => {
    expect(await run(left, operator, right)).toEqual({ result: expected });
  });

  it('keeps equals strict about types', async () => {
    expect(await run(5, 'equals', '5')).toEqual({ result: false });
  });

  it('only searches text', () => {
    expect(
      compare.validate?.({ operator: 'contains', left: 5, right: 'a' }),
    ).toEqual(['contains needs text']);
    expect(
      compare.validate?.({ operator: 'contains', left: 'a', right: '' }),
    ).toEqual(['contains needs a non-empty text']);
    // A value that is a reference is checked when the run starts
    expect(compare.validate?.({ operator: 'contains', right: 'bug' })).toEqual(
      [],
    );
  });
});
