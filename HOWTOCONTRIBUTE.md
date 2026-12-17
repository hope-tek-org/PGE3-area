# How to contribute

Commands run from `backend/`. Before every commit: `npm run lint && npm test && npm run build`. CI also runs `npm run test:e2e`.

## Add or change a route

Document every status with `@nestjs/swagger` decorators and response shapes in `src/responses.ts`, then call each in `test/openapi.e2e-spec.ts`. The test fails otherwise.

## Add a node type

A service is the prefix of a node id (`github.create_issue` belongs to `github`). The engine, the API and `about.json` need no change.

### 1. Create `src/nodes/<service>/<name>.ts`

Example, a trivial reaction, `src/nodes/core/log.ts`:

```ts
import { Logger } from '@nestjs/common';
import type { ReactionNode } from '../node.js';

export const log: ReactionNode = {
  kind: 'reaction',
  id: 'core.log',
  description: 'Write a message in the server log',
  params: {
    message: { type: 'string', required: true, description: 'Text to log' },
  },
  outputs: {},

  async execute({ message }) {
    new Logger('core.log').log(message as string);
    return {};
  },
};
```

### 2. Register it in `src/nodes/index.ts`

```ts
import { log } from './core/log.js';
// ...and add `log` to NODE_TYPES
```

### 3. Check

1. `npm run lint && npm test && npm run build`
2. `npm run start`, then `curl localhost:3000/about.json`: `core.log` is listed.
3. Save a workflow with this step and run it (see [README](backend/README.md)):

```json
{ "id": "note", "type": "core.log", "params": { "message": "{{ trigger.title }}" } }
```

Commit only these two files.

## Add a service

A service is a folder of nodes for one third party, e.g. `src/nodes/github/`. `core` is not a service and needs none of this.

1. Put the nodes in `src/nodes/<service>/`.
2. Add `src/nodes/<service>/service.ts` exporting a `ServiceInfo`. See empty reference at [`backend/src/nodes/service.ts`](/backend/src/nodes/service.ts). Here is GitHub's one as an example.
```ts
export const githubService: ServiceInfo = {
  name: 'github',
  displayName: 'GitHub',
  description: 'Issues and repositories',
  url: 'https://github.com',
  healthUrl: 'https://api.github.com/rate_limit',
  color: '#3c3c3c', // Background color used for the service square in the frontend
  icon: fileURLToPath(new URL('./assets/icon.webp', import.meta.url)),
  docsUrl: 'https://docs.github.com/en/rest',
  tokenHelpUrl: 'https://github.com/settings/personal-access-tokens'
};
```

3. Put the logo in `src/nodes/<service>/assets/` (png, webp, svg or jpg) according to your reference in the `icon` field.
4. Register the nodes in `NODE_TYPES` and the service in `SERVICES`, both in `src/nodes/index.ts`.

| Field | Role |
|---|---|
| `name` | Folder name and node id prefix |
| `displayName`, `description` | Shown to users |
| `url` | Home page of the service |
| `healthUrl` | Reported by `/health`: any answer below 500 means reachable |
| `color` | Background of the service's tile, `#rrggbb` |
| `icon` | Absolute path of the logo (`fileURLToPath(new URL('./assets/icon.webp', import.meta.url))`), served by `GET /services/<name>/icon` |
| `docsUrl`, `tokenHelpUrl` | Optional links; all URLs must be https |

The server refuses to start if a service has no nodes, a node has no service, or a field is invalid.

## Node interface

Defined in [`src/nodes/node.ts`](backend/src/nodes/node.ts).

| Member | Role |
|---|---|
| `kind` | `action`, `reaction` or `condition` |
| `id` | `<service>.<name>`; never rename it, saved workflows use it |
| `description` | Shown in `about.json` |
| `params` | Inputs: `type`, `description`, `required`, `default`, `enum` |
| `outputs` | Keys later nodes may reference |
| `requiresConnection` | Set if the node acts for the user; `context.token` is then their token for the service |
| `validate(params)` | Optional extra rules; on save, sees literal values only |
| `execute(params, context)` | Reactions and conditions: returns the outputs; throws to fail the run |
| `poll(params, context, since)` | Actions only: events at or after `since`, oldest first, each `{ id, outputs }` |
| `sample(params, context)` | Actions only: outputs of a recent real event, for "run now"; throws if none |

- Types, required params and references are checked for you.
- A condition returns `{ result: boolean }`.
- Use `context.fetch` and `context.env`, not the globals: they add timeouts and ease testing.
- Never put a secret in outputs or error messages: both are stored.
- Add a new server secret to `.env.example`. User tokens never go there.
- Event ids must not come back after the run retention period.
- New personal data or third party: update `PRIVACY.md`.

## Commit messages (Karma)

```
<type>(<scope>): <subject>

<body: why, optional>

<footer: optional, e.g. Closes #12, BREAKING CHANGE: ...>
```

| Type | Use |
|---|---|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation only |
| `style` | Formatting, no code change |
| `refactor` | Code change, same behaviour |
| `test` | Tests only |
| `chore` | Build, dependencies, tooling |

Subject: imperative, lowercase, no final period. Example: `feat(nodes): add core.log reaction`
