# Architecture

## Components

```mermaid
flowchart LR
  client[Client] -->|HTTP + JWT| api[API, NestJS]
  api --> db[(PostgreSQL)]
  scheduler[Scheduler] --> db
  scheduler --> engine[Engine]
  api -->|RUN NOW| scheduler
  engine --> registry[Node registry]
  engine --> ext[GitHub]
```

API, scheduler and engine run in one server process. The web and mobile clients are not connected yet.

| Backend parts | Role |
|---|---|
| `auth`, `users`, `account` | Sign in, export, deletion |
| `connections` | Users' service tokens |
| `workflows` | Routes, storage, scheduler |
| `engine` | Validation, references, execution |
| `nodes` | One file per action, reaction or condition |
| `health` |  Health check |
| `about` | OpenAPI description  |

## Workflow model

- One action, then ordered steps.
- A condition is optional, unique and last; its branches do not merge and each needs a step.
- References (`{{ trigger.city }}`, `{{ step_id.url }}`) are limited to declared outputs of earlier nodes, checked on save. They substitute data, never run code.

## Execution and failures

1. Every 20 seconds, the scheduler asks each enabled workflow's action if an event is due.
2. It claims the event by inserting a run, unique on `workflowId` + `eventId`.
3. The engine walks the nodes, using the owner's token where needed.
4. It stores the status and each step's outputs or error.

| Case | Behaviour |
|---|---|
| Step fails or value is missing | Run stops, `failed`, no retry |
| Server crashes mid-run | Run stays `running`, not replayed |
| Server down at the scheduled time | Runs if back within 60 min |
| Slow third party | Request aborted after 10 s |

The scheduler executes 10 workflows at a time and skips ticks while busy. A manual run executes inside the HTTP request.

## Persistence

<img src="../img/dbdiagram.png" width=600></img>

See [`database.dbml`](database.dbml) for complete information on the database;.

## Decisions

> [!NOTE]
> Most of these decisions are temporary and will later be replaced by something better.

- Static node registration: Avoids loading third-party code, but adding nodes requires a rebuild.
- JSON definitions: Stores each definition as a whole and avoids schema changes for new node types, but makes querying more inconvenient.
- Server-side polling: Keeps the MVP simple, but long-running tasks can delay others and require a single process. Will be replaced by an orchestrator.
- At-most-once execution: Avoids duplicate runs, but crashed runs are lost.
- User-provided tokens: Faster to implement than OAuth2, but requires manual setup.
- Schema synchronisation: Speeds up development, but is unsafe for production data compared to migrations.

## Additional features 

| Criteria | Where to observe | State |
|---|---|---|
| **ENG-EXT** Common interface | `backend/src/nodes/node.ts` | ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Registration at start up, no dynamic loading | `nodes/index.ts`, `nodes/registry.ts` |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Adding a node does not change the engine | Well... | ![#e46930](https://placehold.co/15x15/e46930/e46930.png) Show with a commit |
| Contribution procedure | [HOWTOCONTRIBUTE.md](/HOWTOCONTRIBUTE.md) |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| `about.json` generated | `GET /about.json` |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| **SYS-HEALTH** Status per dependency | `GET /health` | ![#e46930](https://placehold.co/15x15/e46930/e46930.png) No sign-in provider yet |
| Required failure fails; database identified | `docker compose stop postgres` |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Answer within 1 second, nothing sensitive | `backend/test/health.e2e-spec.ts` |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| **SEC-GDPR** Data inventory | [PRIVACY.md](/PRIVACY.md) |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Export from the web client | `GET /account/export` | ![#e46930](https://placehold.co/15x15/e46930/e46930.png) API only |
| Deletion, tokens destroyed | `DELETE /account` |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Retention enforced | `purgeOldRuns`, e2e test |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| Backups documented | [PRIVACY.md](/PRIVACY.md) |  ![#73eb0c](https://placehold.co/15x15/73eb0c/73eb0c.png) Done |
| **ENG-ASYNC** | | ![#f03c15](https://placehold.co/15x15/f03c15/f03c15.png) Not finished |
| **ENG-TEMPLATES** | | ![#f03c15](https://placehold.co/15x15/f03c15/f03c15.png) Not started |
