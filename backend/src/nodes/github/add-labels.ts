import type { ReactionNode, Values } from '../node.js';
import { HEALTH_URL, github, validRepository } from './api.js';

/** GitHub refuses longer label names. */
const MAX_LABEL = 50;

export const addLabels: ReactionNode = {
  kind: 'reaction',
  id: 'github.add_labels',
  description: 'Add labels to an issue (a missing label is created)',
  requiresConnection: true,
  healthUrl: HEALTH_URL,
  params: {
    repository: { type: 'string', required: true, description: 'owner/name' },
    issue_number: {
      type: 'number',
      required: true,
      description: 'Number of the issue',
    },
    labels: {
      type: 'string[]',
      required: true,
      description: 'Labels to add; the existing ones are kept',
    },
  },
  outputs: {
    labels: {
      type: 'string[]',
      description: 'All the labels of the issue now',
    },
  },

  validate({ repository, issue_number, labels }: Values) {
    const errors = validRepository(repository);
    if (
      typeof issue_number === 'number' &&
      !(Number.isInteger(issue_number) && issue_number > 0)
    )
      errors.push('issue_number must be a positive whole number');
    if (Array.isArray(labels)) {
      if (labels.length === 0) errors.push('labels must not be empty');
      if (
        labels.some(
          (l) => typeof l !== 'string' || !l.trim() || l.length > MAX_LABEL,
        )
      )
        errors.push(`each label must be 1 to ${MAX_LABEL} characters`);
    }
    return errors;
  },

  async execute({ repository, issue_number, labels }, context) {
    const applied = (
      await github<{ name: string }[]>(
        context,
        repository as string,
        `/issues/${issue_number as number}/labels`,
        { method: 'POST', body: { labels } },
      )
    ).map((l) => l.name);
    const names = applied.map((n) => n.toLowerCase());
    if ((labels as string[]).some((l) => !names.includes(l.toLowerCase()))) {
      throw new Error(
        `GitHub accepted the request for issue #${issue_number as number} but did not apply the labels`,
      );
    }
    return { labels: applied };
  },
};
