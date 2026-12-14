#!/usr/bin/env bash
# End-to-end demo of backend/examples/label-bug-issues.json.
# Usage, from the repository root:  ./scripts/demo.sh OWNER/REPO
# The GitHub token is asked for (or read from GH_TOKEN). It needs "Issues: Read and write".
# Options: API=http://localhost:3000  AUTO=1 (no pauses)
set -euo pipefail

REPO=${1:?usage: $0 OWNER/REPO}
API=${API:-http://localhost:${BACKEND_PORT:-3000}}
GITHUB_API=${GITHUB_API:-https://api.github.com}
EXAMPLE="$(dirname "$0")/../backend/examples/label-bug-issues.json"
command -v jq >/dev/null || { echo "Install jq first: sudo dnf install jq"; exit 1; }
[ -n "${GH_TOKEN:-}" ] || { read -rsp "GitHub token: " GH_TOKEN; echo; }

TOKEN=''
ISSUES=()
PASSWORD='password123'

step()  { printf '\n\033[1;34m== %s\033[0m\n' "$*"; }
pause() { [ -n "${AUTO:-}" ] || read -rp "   [Enter]" _; }
die()   { echo "FAILED: $*" >&2; exit 1; }

# api METHOD PATH EXPECTED_STATUS [BODY]: prints the response body
api() {
  local out status
  out=$(curl -sS -X "$1" "$API$2" -w '\n%{http_code}' \
    -H 'Content-Type: application/json' \
    ${TOKEN:+-H "Authorization: Bearer $TOKEN"} \
    ${4:+-d "$4"}) || die "cannot reach $API (is the stack up?)"
  status=${out##*$'\n'}
  out=${out%$'\n'*}
  [ "$status" = "$3" ] || die "$1 $2 answered $status instead of $3: $out"
  printf '%s' "$out"
}

# gh METHOD PATH [BODY]: calls GitHub directly, to create and check issues
gh() {
  curl -sS --fail-with-body -X "$1" "$GITHUB_API/repos/$REPO$2" \
    -H "Authorization: Bearer $GH_TOKEN" -H 'Accept: application/vnd.github+json' \
    -H 'User-Agent: area-demo' ${3:+-d "$3"} || die "GitHub refused $1 $2"
}

cleanup() {
  [ -n "$TOKEN" ] || return 0
  step "Cleanup: close the demo issues, delete the demo account"
  for n in ${ISSUES[@]+"${ISSUES[@]}"}; do
    gh PATCH "/issues/$n" '{"state":"closed"}' >/dev/null || true
  done
  api DELETE /account 204 "{\"password\":\"$PASSWORD\"}" >/dev/null
  echo "Done: account, token, workflow and runs are deleted."
}
trap cleanup EXIT

step "1. The server and its dependencies are up"
api GET /health 200 | jq .
pause

step "2. What the server offers (generated from the node registry)"
api GET /about.json 200 | jq -r '.server.services[] | "\(.name): actions=\([.actions[].name]) reactions=\([.reactions[].name])"'
pause

step "3. Register a user"
EMAIL="demo-$(date +%s)@example.com"
TOKEN=$(api POST /auth/register 201 "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r .accessToken)
api GET /auth/me 200 | jq .

step "4. Give the backend this user's GitHub token (stored encrypted)"
api PUT /connections/github 204 "$(jq -n --arg t "$GH_TOKEN" '{token:$t}')" >/dev/null
api GET /connections 200 | jq .
pause

step "5. Create the workflow: new issue -> title contains 'bug'? -> label 'bug' or 'backlog'"
WORKFLOW=$(sed "s#OWNER/REPO#$REPO#g" "$EXAMPLE")
ID=$(api POST /workflows 201 "$WORKFLOW" | jq -r .id)
api GET "/workflows/$ID" 200 | jq '{name, enabled, definition}'
pause

step "6. Open two issues on GitHub"
# Only issues newer than the workflow count; leave room for clock differences
sleep 5
for title in "Login bug on the home page" "Add a dark mode"; do
  n=$(gh POST /issues "$(jq -n --arg t "$title" '{title:$t}')" | jq -r .number)
  ISSUES+=("$n")
  echo "#$n $title"
done

step "7. Wait for the scheduler (checks every 20 s, nobody calls 'run')"
for _ in $(seq 30); do
  RUNS=$(api GET "/workflows/$ID/runs" 200)
  [ "$(jq '[.[] | select(.status != "running")] | length' <<<"$RUNS")" -ge 2 ] && break
  printf '.'; sleep 3
done
echo
[ "$(jq length <<<"$RUNS")" -ge 2 ] || die "no run after 90 s: see 'docker compose logs backend'"
jq -r 'reverse | .[] | "\(.status)  \(.steps[0].outputs.title // "?")  ->  " +
  ([.steps[1:][] | "\(.id) \(.error // (.outputs | tostring))"] | join(", "))' <<<"$RUNS"
[ "$(jq '[.[] | select(.status != "success")] | length' <<<"$RUNS")" = 0 ] || die "a run failed, see above"

step "8. Check on GitHub"
for n in "${ISSUES[@]}"; do
  gh GET "/issues/$n" | jq -r '"#\(.number) \(.title): \([.labels[].name])  \(.html_url)"'
done
pause

step "9. Run on demand (uses the latest issue)"
api POST "/workflows/$ID/run" 200 | jq '{eventId, status}'
pause

step "10. Modify, then disable"
api PATCH "/workflows/$ID" 200 '{"name":"Renamed by PATCH"}' | jq '{name, enabled}'
api PATCH "/workflows/$ID" 200 '{"enabled":false}' | jq '{name, enabled}'
echo "A disabled workflow refuses to run:"
api POST "/workflows/$ID/run" 409 | jq -r .message
pause

step "11. Export the user's data (GDPR)"
api GET /account/export 200 | jq '{account, connections, workflows: (.workflows | length), runs: (.runs | length)}'
pause
