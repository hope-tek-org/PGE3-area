import type { NodeType } from './node.js';
import { compare } from './core/compare.js';
import { manual } from './core/manual.js';
import { addLabels } from './github/add-labels.js';
import { createIssue } from './github/create-issue.js';
import { newIssue } from './github/new-issue.js';
import { githubService } from './github/service.js';
import type { ServiceInfo } from './service.js';

/** The only place where services and node types are registered. */
export const SERVICES: readonly ServiceInfo[] = [githubService];

export const NODE_TYPES: readonly NodeType[] = [
  compare,
  manual,
  newIssue,
  addLabels,
  createIssue,
];
