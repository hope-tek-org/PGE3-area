import type { NodeContext } from '../node.js';
import { createIssue } from './create-issue.js';

const params = {
  repository: 'owner/repo',
  title: 'Crash',
  body: 'details',
  labels: ['warning'],
};
const reply = (status: number, data: unknown = {}) =>
  new Response(JSON.stringify(data), { status });
const created = (labels: string[] = ['warning']) =>
  reply(201, {
    number: 7,
    html_url: 'https://github.com/owner/repo/issues/7',
    labels: labels.map((name) => ({ name })),
  });
const context = (answer: () => Response | Promise<Response>) => {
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

describe('github.create_issue', () => {
  it("posts the issue to the repository with the owner's token", async () => {
    const { fetch, ctx } = context(() => created());
    const outputs = await createIssue.execute(params, ctx);

    expect(outputs).toEqual({
      number: 7,
      url: 'https://github.com/owner/repo/issues/7',
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/owner/repo/issues');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ghp_x');
    expect(JSON.parse(init.body as string)).toEqual({
      title: 'Crash',
      body: 'details',
      labels: ['warning'],
    });
  });

  it.each([
    [401, /401.*invalid or expired/],
    [403, /403.*Issues: Read and write/],
    [404, /404.*does not exist/],
    [410, /410.*issues are disabled/],
    [422, /422.*refused the issue content/],
    [500, /500.*unexpected GitHub answer/],
  ])('explains a GitHub %i', async (status, message) => {
    const { ctx } = context(() => reply(status));
    await expect(createIssue.execute(params, ctx)).rejects.toThrow(message);
  });

  it('relays the reason GitHub gives, and survives a non-JSON error', async () => {
    const { ctx } = context(() => reply(422, { message: 'Validation Failed' }));
    await expect(createIssue.execute(params, ctx)).rejects.toThrow(
      /GitHub says: "Validation Failed"/,
    );
    const html = context(
      () => new Response('<html>bad gateway</html>', { status: 502 }),
    );
    await expect(createIssue.execute(params, html.ctx)).rejects.toThrow(/502/);
  });

  it('never puts the token in an error', async () => {
    const { ctx } = context(() => reply(401, { message: 'Bad credentials' }));
    const error = await createIssue.execute(params, ctx).catch((e: Error) => e);
    expect((error as Error).message).not.toContain('ghp_x');
  });

  it('fails when GitHub accepts the issue but drops its labels', async () => {
    const { ctx } = context(() => created([]));
    await expect(createIssue.execute(params, ctx)).rejects.toThrow(
      /#7 created, but GitHub ignored the labels/,
    );
  });

  it('compares labels without regard to case', async () => {
    const { ctx } = context(() => created(['Warning']));
    await expect(createIssue.execute(params, ctx)).resolves.toMatchObject({
      number: 7,
    });
  });

  it('lets a network failure fail the node', async () => {
    const { ctx } = context(() => {
      throw new TypeError('fetch failed');
    });
    await expect(createIssue.execute(params, ctx)).rejects.toThrow(
      'fetch failed',
    );
  });

  it.each(['owner/repo', 'my-org/my.repo_2', 'a/b'])(
    'accepts %s',
    (repository) => {
      expect(createIssue.validate?.({ repository })).toEqual([]);
    },
  );

  it.each(['a/..', 'a/.', '../x', 'a/b/c', 'a b/c', 'a/b?x=1', '/repos', ''])(
    'refuses %j, which could change the API path',
    (repository) => {
      expect(createIssue.validate?.({ repository })).toEqual([
        'repository must be owner/name',
      ]);
    },
  );
});
