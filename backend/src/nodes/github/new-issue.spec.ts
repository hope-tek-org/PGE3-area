import type { NodeContext } from '../node.js';
import { newIssue } from './new-issue.js';

const issue = (id: number, created: string, extra: object = {}) => ({
  id,
  number: id - 1000,
  title: `Issue ${id}`,
  body: null,
  html_url: `https://github.com/o/r/issues/${id - 1000}`,
  created_at: created,
  user: { login: 'alice' },
  labels: [],
  ...extra,
});
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

/** GitHub with these pages of issues, newest first. */
const context = (pages: unknown[][], status = 200) => {
  const fetch = vi.fn(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'));
    return reply(status === 200 ? (pages[page - 1] ?? []) : {}, status);
  });
  return {
    fetch,
    ctx: {
      env: () => undefined,
      fetch,
      token: 'ghp_x',
    } as unknown as NodeContext,
  };
};
const since = new Date('2026-12-14T10:00:00.400Z');
const params = { repository: 'o/r' };

describe('github.new_issue', () => {
  it('reports the issues opened since, oldest first, with what they publish', async () => {
    const { ctx, fetch } = context([
      [
        issue(1003, '2026-12-14T10:05:00Z'),
        issue(1002, '2026-12-14T10:01:00Z', {
          body: 'It crashes',
          labels: [{ name: 'help wanted' }],
        }),
        issue(1001, '2026-12-14T09:00:00Z'),
      ],
    ]);
    const events = await newIssue.poll(params, ctx, since);

    expect(events.map((e) => e.id)).toEqual(['issue:1002', 'issue:1003']);
    expect(events[0].outputs).toEqual({
      repository: 'o/r',
      number: 2,
      title: 'Issue 1002',
      body: 'It crashes',
      url: 'https://github.com/o/r/issues/2',
      author: 'alice',
      labels: ['help wanted'],
    });
    expect(events[1].outputs.body).toBe('');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(
      /^https:\/\/api\.github\.com\/repos\/o\/r\/issues\?state=all&sort=created&direction=desc/,
    );
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ghp_x');
  });

  it('gives the same id to the same issue at every poll', async () => {
    const page = [[issue(1002, '2026-12-14T10:01:00Z')]];
    const first = await newIssue.poll(params, context(page).ctx, since);
    const second = await newIssue.poll(params, context(page).ctx, since);
    expect(second.map((e) => e.id)).toEqual(first.map((e) => e.id));
  });

  it('ignores pull requests, which GitHub lists as issues', async () => {
    const { ctx } = context([
      [
        issue(1002, '2026-12-14T10:02:00Z', { pull_request: {} }),
        issue(1001, '2026-12-14T10:01:00Z'),
      ],
    ]);
    const events = await newIssue.poll(params, ctx, since);
    expect(events.map((e) => e.id)).toEqual(['issue:1001']);
  });

  it('does not miss an issue created in the second the workflow was saved', async () => {
    // GitHub says 10:00:00, the workflow was saved at 10:00:00.400
    const { ctx } = context([[issue(1001, '2026-12-14T10:00:00Z')]]);
    expect(await newIssue.poll(params, ctx, since)).toHaveLength(1);
  });

  it('reports nothing for a repository without new issues', async () => {
    const { ctx } = context([[issue(1001, '2026-12-14T09:00:00Z')]]);
    expect(await newIssue.poll(params, ctx, since)).toEqual([]);
  });

  it('reads the next page while a whole page is new, and stops at the first old issue', async () => {
    const fresh = (from: number) =>
      Array.from({ length: 30 }, (_, i) =>
        issue(from - i, '2026-12-14T11:00:00Z'),
      );
    const { ctx, fetch } = context([
      fresh(2000),
      [issue(1970, '2026-12-14T11:00:00Z'), issue(1, '2020-01-01T00:00:00Z')],
    ]);
    const events = await newIssue.poll(params, ctx, since);
    expect(events).toHaveLength(31);
    expect(events[0].id).toBe('issue:1970');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never reads more than five pages', async () => {
    const full = Array.from({ length: 30 }, (_, i) =>
      issue(5000 - i, '2026-12-14T11:00:00Z'),
    );
    const { ctx, fetch } = context(Array.from({ length: 9 }, () => full));
    await newIssue.poll(params, ctx, since);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it.each([
    [401, /401.*invalid or expired/],
    [404, /404.*does not exist/],
  ])(
    'fails the poll with a readable reason on a GitHub %i',
    async (status, message) => {
      const { ctx } = context([], status);
      await expect(newIssue.poll(params, ctx, since)).rejects.toThrow(message);
    },
  );

  it('samples the latest issue, skipping pull requests', async () => {
    const { ctx } = context([
      [
        issue(1003, '2026-12-14T10:05:00Z', { pull_request: {} }),
        issue(1002, '2026-12-14T10:01:00Z'),
      ],
    ]);
    expect((await newIssue.sample(params, ctx)).number).toBe(2);
  });

  it('says so when there is no issue to sample', async () => {
    const { ctx } = context([[]]);
    await expect(newIssue.sample(params, ctx)).rejects.toThrow(
      /No issue in o\/r to run on/,
    );
  });

  it('only accepts owner/name', () => {
    expect(newIssue.validate?.({ repository: 'a/..' })).toEqual([
      'repository must be owner/name',
    ]);
  });
});
