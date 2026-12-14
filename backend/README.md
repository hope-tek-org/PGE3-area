# AREA backend

## Run for development

Here: Node 22+ and `docker compose up -d postgres`.

```sh
cp .env.example .env   # set JWT_SECRET, ENCRYPTION_KEY, DATABASE_URL
npm ci
npm run start
```

Changing `ENCRYPTION_KEY` makes stored tokens unreadable.

## Test

```sh
npm test
npm run test:e2e   # needs DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY exported; use a test database
```

## API

Full description: `/docs` and `/openapi.json`. All routes but `register`, `login`, `about.json` and `health` need `Authorization: Bearer <token>`.

| Route | Role |
|---|---|
| `POST /auth/register`, `POST /auth/login` | Get a token |
| `GET /about.json` | OpenAPI description |
| `GET /health` | Status of each dependency |
| `GET /connections`, `PUT`, `DELETE /connections/:service` | Users' service tokens |
| `POST`, `GET /workflows` | Create, list |
| `GET`, `DELETE /workflows/:id` | Read, delete |
| `PATCH /workflows/:id` | Change `name`, `enabled`, `trigger`, `steps` (each replaced whole) |
| `POST /workflows/:id/run` | Run now |
| `GET /workflows/:id/runs` | Last 50 runs |
| `GET /account/export`, `DELETE /account` | Export or delete your data |

## Health

`GET /health` answers within 1 s: 200, or 503 if a required dependency is down.

| Check | Required | Up when |
|---|---|---|
| `database` | yes | `SELECT 1` answers |
| `scheduler` | yes | A tick completed in the last 2 min |
| `github` | no | The API answers (result cached 30 s) |

A third party outage gives 200 with `"status": "degraded"`. No OAuth/OIDC provider is used yet; `github` checks the API that user tokens authenticate against.

Demo: `docker compose stop postgres`, then `curl -i localhost:3000/health`.

## Demo

The example `examples/label-bug-issues.json` watches a repository and labels each new issue: `bug` if its title contains "bug" (any case), `backlog` otherwise.

```
github.new_issue
  └─ core.compare: trigger.title contains "bug"
       ├─ then: github.add_labels bug
       └─ else: github.add_labels backlog
```

Replace `OWNER/REPO` in the file. Create a [fine-grained token](https://github.com/settings/personal-access-tokens) for that repository with "Issues: Read and write" (it is used to read issues and to label them). Then (needs `jq`):

```sh
API=localhost:3000
json='Content-Type: application/json'
TOKEN=$(curl -s $API/auth/register -H "$json" \
  -d '{"email":"demo@example.com","password":"password123"}' | jq -r .accessToken)
auth="Authorization: Bearer $TOKEN"

curl -X PUT $API/connections/github -H "$auth" -H "$json" -d '{"token":"github_pat_..."}'
ID=$(curl -s $API/workflows -H "$auth" -H "$json" -d @examples/label-bug-issues.json | jq -r .id)
```

- Open an issue in the repository. Within about 20 seconds, the run appears in `GET /workflows/$ID/runs`, and the issue has its label.
- `curl -s -X POST $API/workflows/$ID/run -H "$auth" | jq` runs on the latest issue of the repository, and really labels it. The run fails with an explanation if the repository has no issue.
- `curl -s -X PATCH $API/workflows/$ID -H "$auth" -H "$json" -d '{"enabled":false}'` to disable the AREA.

## How events are detected

- Every 20 seconds the hook asks each enabled workflow's **action** what happened (`poll`). `github.new_issue` lists the repository's issues, newest first, and keeps those created since the workflow was last saved (never more than 1 h back, so a short outage is caught up). Pull requests are ignored.
- Each event has a stable id (`issue:<GitHub id>`). `UNIQUE(workflowId, eventId)` guarantees one run per event, even across restarts or several server instances.
- The event is **claimed** before it runs. If a step fails, the run is recorded as failed and the event isn't replayed.
- Saving a workflow (including renaming or re-enabling it) resets its starting point: issues opened before won't be processed.
- A condition has two branches; only one of them may be empty. One condition per workflow.

## Design

Workflow model, failures and storage: [`Architecture/BACKEND.md`](/docs/Architecture/BACKEND.md). Personal data: [`PRIVACY.md`](/PRIVACY.md).
