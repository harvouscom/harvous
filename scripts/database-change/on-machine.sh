#!/usr/bin/env bash
#
# Run apply.sh on a temporary Fly machine, print its REPORT lines, and destroy the machine whatever
# happened. Used by .github/workflows/database-change.yml.
#
# The machine gets the connection string from the app's own secrets and has no public address.

set -euo pipefail

STEP="${1:?usage: on-machine.sh check|apply <file.sql>}"
FILE="${2:?usage: on-machine.sh check|apply <file.sql>}"
NAME="database-change-$STEP-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"

machine() { flyctl machine list --json | jq -r --arg name "$NAME" ".[] | select(.name == \$name) | $1"; }
destroy() {
  local id
  id="$(machine .id)"
  [ -z "$id" ] || flyctl machine destroy "$id" --force
}
trap destroy EXIT

flyctl machine run postgres:18 bash /apply.sh "$STEP" --name "$NAME" --region iad --restart no \
  --detach --vm-size shared-cpu-1x --vm-memory 512 \
  --file-local /apply.sh="$(dirname "$0")/apply.sh" --file-local /change.sql="$FILE" > /dev/null

id="$(machine .id)"
for _ in $(seq 1 120); do
  [ "$(machine .state)" = stopped ] && break
  sleep 5
done
sleep 5 # the last log lines trail the exit

flyctl logs --machine "$id" --no-tail | grep -o 'REPORT .*' | sed 's/^REPORT //' | tee report.txt
grep -qx 'result: ok' report.txt
