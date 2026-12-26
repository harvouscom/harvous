#!/usr/bin/env bash
#
# Run one step of the database move on a temporary Fly machine, print its REPORT lines, and destroy
# the machine whatever happened. Used by .github/workflows/database-move.yml.
#
# The machine gets the connection strings from the app's own secrets and has no public address. Its
# full log stays in Fly; only REPORT lines are printed, because the workflow's log is public.

set -euo pipefail

STEP="${1:?usage: on-machine.sh <step>}"
NAME="database-move-$STEP-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
HERE="$(dirname "$0")"

machine() { flyctl machine list --json | jq -r --arg name "$NAME" ".[] | select(.name == \$name) | $1"; }
destroy() {
  local id
  id="$(machine .id)"
  [ -z "$id" ] || flyctl machine destroy "$id" --force
}
trap destroy EXIT

options=(--name "$NAME" --region iad --restart no --detach --vm-size shared-cpu-2x --vm-memory 1024)
if [ "$STEP" = driver ]; then
  flyctl machine run node:22-slim sh -c 'cd /move && npm install --silent --no-save postgres@3.4.8 && node driver.mjs' "${options[@]}" \
    --file-local /move/driver.mjs="$HERE/driver.mjs" \
    --file-local /move/url.ts="$HERE/../../server/db/url.ts" > /dev/null
else
  flyctl machine run postgres:18 bash /move.sh "$STEP" "${options[@]}" \
    --file-local /move.sh="$HERE/move.sh" > /dev/null
fi

id="$(machine .id)"
for _ in $(seq 1 480); do
  [ "$(machine .state)" = stopped ] && break
  sleep 5
done
sleep 5 # the last log lines trail the exit

flyctl logs --machine "$id" --no-tail | grep -o 'REPORT .*' | sed 's/^REPORT //' | tee report.txt
grep -qx 'result: ok' report.txt
