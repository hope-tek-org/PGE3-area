import type { NodeType } from './node.js';
import { compare } from './core/compare.js';
import { manual } from './core/manual.js';
import { addLabels } from './github/add-labels.js';
import { createIssue } from './github/create-issue.js';
import { newIssue } from './github/new-issue.js';

/** The only place where node types are registered. */
export const NODE_TYPES: readonly NodeType[] = [
  compare,
  manual,
  newIssue,
  addLabels,
  createIssue,
];
