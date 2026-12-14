import type { NodeContext } from '../node.js';
import { addLabels } from './add-labels.js';

const params = { repository: 'o/r', issue_number: 7, labels: ['bug'] };
const reply = (status: number, data: unknown = {}) =>
  new Response(JSON.stringify(data), { status });
const context = (answer: () => Response) => {
  const fetch = vi.fn(async () => answer());
  return {
    fetch,
    ctx: {
      env: () => undefined,
      fetch,
      token: 'ghp_x',
    } as unknown as NodeContext,
  };
};
const labelled = (...names: string[]) =>
  reply(
    200,
    names.map((name) => ({ name })),
  );

describe('github.add_labels', () => {
  it("adds the labels to the issue, with the owner's token", async () => {
    const { fetch, ctx } = context(() => labelled('help wanted', 'bug'));
    const outputs = await addLabels.execute(params, ctx);

    expect(outputs).toEqual({ labels: ['help wanted', 'bug'] });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/o/r/issues/7/labels');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ghp_x');
    expect(JSON.parse(init.body as string)).toEqual({ labels: ['bug'] });
  });

  it('compares labels without regard to case', async () => {
    const { ctx } = context(() => labelled('Bug'));
    await expect(addLabels.execute(params, ctx)).resolves.toEqual({
      labels: ['Bug'],
    });
  });

  it('fails when GitHub answers but does not apply the labels', async () => {
    const { ctx } = context(() => labelled('other'));
    await expect(addLabels.execute(params, ctx)).rejects.toThrow(
      /did not apply the labels/,
    );
  });

  it.each([
    [401, /401.*invalid or expired/],
    [403, /403.*Issues: Read and write/],
    [404, /404.*does not exist/],
    [422, /422/],
  ])('explains a GitHub %i', async (status, message) => {
    const { ctx } = context(() => reply(status));
    await expect(addLabels.execute(params, ctx)).rejects.toThrow(message);
  });

  it('never puts the token in an error', async () => {
    const { ctx } = context(() => reply(401, { message: 'Bad credentials' }));
    const error = await addLabels.execute(params, ctx).catch((e: Error) => e);
    expect((error as Error).message).not.toContain('ghp_x');
  });

  it.each([
    ['an empty list', { labels: [] }, /must not be empty/],
    ['a blank label', { labels: [' '] }, /1 to 50 characters/],
    [
      'a 51 character label',
      { labels: ['a'.repeat(51)] },
      /1 to 50 characters/,
    ],
    ['issue 0', { issue_number: 0 }, /positive whole number/],
    ['issue 1.5', { issue_number: 1.5 }, /positive whole number/],
    ['issue -3', { issue_number: -3 }, /positive whole number/],
    [
      'a repository that changes the path',
      { repository: '../x' },
      /owner\/name/,
    ],
  ])('refuses %s', (_, change, message) => {
    expect(addLabels.validate?.({ ...params, ...change }).join()).toMatch(
      message,
    );
  });

  it('accepts a valid call', () => {
    expect(addLabels.validate?.(params)).toEqual([]);
  });
});
