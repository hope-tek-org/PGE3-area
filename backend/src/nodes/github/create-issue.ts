import type { ReactionNode } from '../node.js';
import { HEALTH_URL, github, validRepository } from './api.js';

export const createIssue: ReactionNode = {
  kind: 'reaction',
  id: 'github.create_issue',
  description: 'Open an issue in a GitHub repository',
  requiresConnection: true,
  // This route does not count against the rate limit
  healthUrl: HEALTH_URL,
  params: {
    repository: { type: 'string', required: true, description: 'owner/name' },
    title: { type: 'string', required: true, description: 'Issue title' },
    body: { type: 'string', default: '', description: 'Issue body (Markdown)' },
    labels: { type: 'string[]', default: [], description: 'Labels to set' },
  },
  outputs: {
    number: { type: 'number', description: 'Issue number' },
    url: { type: 'string', description: 'Issue page' },
  },

  validate: ({ repository }) => validRepository(repository),

  async execute({ repository, title, body, labels }, context) {
    const issue = await github<{
      number: number;
      html_url: string;
      labels: { name: string }[];
    }>(context, repository as string, '/issues', {
      method: 'POST',
      body: { title, body, labels },
    });
    // GitHub silently drops labels when the token may not set them
    const applied = issue.labels.map((l) => l.name.toLowerCase());
    if ((labels as string[]).some((l) => !applied.includes(l.toLowerCase()))) {
      throw new Error(
        `Issue #${issue.number} created, but GitHub ignored the labels`,
      );
    }
    return { number: issue.number, url: issue.html_url };
  },
};
