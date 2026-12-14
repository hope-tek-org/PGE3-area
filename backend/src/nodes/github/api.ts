import type { NodeContext } from '../node.js';

/** `owner/name`. Also prevents the value from changing the API path. */
const REPOSITORY = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

export const validRepository = (repository: unknown): string[] =>
  typeof repository !== 'string' || REPOSITORY.test(repository)
    ? []
    : ['repository must be owner/name'];

export const HEALTH_URL = 'https://api.github.com/rate_limit';

const HINTS: Record<number, string> = {
  401: 'the token is invalid or expired, replace it with PUT /connections/github',
  403: 'the token may not write issues, or GitHub rate-limited it; it needs "Issues: Read and write"',
  404: 'the repository does not exist, or the token cannot see it; give the token access to this repository',
  410: 'issues are disabled on this repository',
  422: 'GitHub refused the issue content (title, body or labels)',
};

function githubProblem(status: number, repository: string, message?: string) {
  const hint = HINTS[status] ?? 'unexpected GitHub answer';
  return `GitHub answered ${status} for ${repository}: ${hint}${message ? ` (GitHub says: "${message}")` : ''}`;
}

/**
 * One call to the API of a repository, with the owner's token.
 * Anything but a success becomes an error that says what to do about it.
 */
export async function github<T>(
  context: NodeContext,
  repository: string,
  path: string,
  request: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await context.fetch(
    `https://api.github.com/repos/${repository}${path}`,
    {
      method: request.method ?? 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${context.token!}`,
        'User-Agent': 'area',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
    },
  );
  if (!response.ok) {
    const { message } = (await response.json().catch(() => ({}))) as {
      message?: string;
    };
    throw new Error(githubProblem(response.status, repository, message));
  }
  return (await response.json()) as T;
}
