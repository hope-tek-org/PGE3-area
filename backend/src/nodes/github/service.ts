import { fileURLToPath } from 'node:url';
import type { ServiceInfo } from '../service.js';

export const githubService: ServiceInfo = {
  name: 'github',
  displayName: 'GitHub',
  description: 'Issues and repositories',
  url: 'https://github.com',
  healthUrl: 'https://api.github.com/rate_limit',
  color: '#3c3c3c',
  icon: fileURLToPath(new URL('./assets/icon.webp', import.meta.url)),
  docsUrl: 'https://docs.github.com/en/rest',
  tokenHelpUrl: 'https://github.com/settings/personal-access-tokens',
};
