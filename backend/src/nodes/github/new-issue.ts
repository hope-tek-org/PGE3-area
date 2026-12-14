import type { ActionNode, NodeContext, TriggerEvent } from '../node.js';
import { HEALTH_URL, github, validRepository } from './api.js';

const PAGE_SIZE = 30;
/** Bounds one poll: more than this many new issues between two polls is not expected. */
const MAX_PAGES = 5;

interface Issue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  created_at: string;
  user: { login: string } | null;
  labels: ({ name: string } | string)[];
  /** GitHub lists pull requests as issues: only they have this key. */
  pull_request?: unknown;
}

const newestFirst = (
  context: NodeContext,
  repository: string,
  page: number,
  size: number,
) =>
  github<Issue[]>(
    context,
    repository,
    `/issues?state=all&sort=created&direction=desc&per_page=${size}&page=${page}`,
  );

const outputsOf = (repository: string, issue: Issue) => ({
  repository,
  number: issue.number,
  title: issue.title,
  body: issue.body ?? '',
  url: issue.html_url,
  author: issue.user?.login ?? '',
  labels: issue.labels.map((l) => (typeof l === 'string' ? l : l.name)),
});

export const newIssue: ActionNode = {
  kind: 'action',
  id: 'github.new_issue',
  description: 'An issue is opened in a GitHub repository',
  requiresConnection: true,
  healthUrl: HEALTH_URL,
  params: {
    repository: { type: 'string', required: true, description: 'owner/name' },
  },
  outputs: {
    repository: { type: 'string', description: 'owner/name' },
    number: { type: 'number', description: 'Issue number' },
    title: { type: 'string', description: 'Issue title' },
    body: {
      type: 'string',
      description: 'Issue body (Markdown), may be empty',
    },
    url: { type: 'string', description: 'Issue page' },
    author: { type: 'string', description: 'Login of the author' },
    labels: {
      type: 'string[]',
      description: 'Labels at the time of detection',
    },
  },

  validate: ({ repository }) => validRepository(repository),

  async poll({ repository }, context, since) {
    // GitHub dates have a precision of one second
    const from = Math.floor(since.getTime() / 1000) * 1000;
    const found: Issue[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const issues = await newestFirst(
        context,
        repository as string,
        page,
        PAGE_SIZE,
      );
      const recent = issues.filter((i) => Date.parse(i.created_at) >= from);
      found.push(...recent.filter((i) => !i.pull_request));
      // A partial page: older issues were reached, or there are no more
      if (recent.length < PAGE_SIZE) break;
    }
    return found.reverse().map((issue): TriggerEvent => ({
      id: `issue:${issue.id}`,
      outputs: outputsOf(repository as string, issue),
    }));
  },

  async sample({ repository }, context) {
    const issues = await newestFirst(
      context,
      repository as string,
      1,
      PAGE_SIZE,
    );
    const latest = issues.find((i) => !i.pull_request);
    if (!latest)
      throw new Error(
        `No issue in ${repository as string} to run on: open one first`,
      );
    return outputsOf(repository as string, latest);
  },
};
