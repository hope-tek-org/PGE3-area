import type { NodeType } from './node.js';

import type { ServiceInfo } from './service.js';

import { compare } from './core/compare.js';
import { manual } from './core/manual.js';

import { githubService } from './github/service.js';
import { addLabels } from './github/add-labels.js';
import { createIssue } from './github/create-issue.js';
import { newIssue } from './github/new-issue.js';

/** The only place where services and node types are registered. */
export const SERVICES: readonly ServiceInfo[] = [
  githubService,
];

export const NODE_TYPES: readonly NodeType[] = [
  // Core
  compare,
  manual,
  
  // Github
  newIssue,
  addLabels,
  createIssue,
];
