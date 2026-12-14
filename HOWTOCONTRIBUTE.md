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
{ "id": "note", "type": "core.log", "params": { "message": "{{ trigger.city }}" } }
```

Commit only these two files.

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
| `healthUrl` | Third party of the service, reported by `/health` |
| `validate(params)` | Optional extra rules; on save, sees literal values only |
| `execute(params, context)` | Returns the outputs; throws to fail the run |
| `occurrence(params, { now, since })` | Actions only: id of the due event, or `null` |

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
