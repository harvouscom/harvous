#!/usr/bin/env bash
#
# Run copy.ts on a temporary Fly machine in the live app, which has live's connection string, print
# its REPORT lines and destroy the machine whatever happened. As scripts/database-change does.

set -euo pipefail

NAME="test-site-copy-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
: "${TEST_SITE_DATABASE_URL:?}" "${TEST_SITE_PEOPLE:?}"

npx esbuild scripts/test-site-copy/copy.ts --bundle --platform=node --target=node22 --format=cjs --alias:@=src --outfile=/tmp/copy.cjs --log-level=warning

machine() { flyctl machine list --json | jq -r --arg name "$NAME" ".[] | select(.name == \$name) | $1"; }
destroy() {
  local id
  id="$(machine .id)"
  [ -z "$id" ] || flyctl machine destroy "$id" --force
}
trap destroy EXIT

flyctl machine run node:22-slim node /copy.cjs --name "$NAME" --region iad --restart no \
  --detach --vm-size shared-cpu-1x --vm-memory 512 --file-local /copy.cjs=/tmp/copy.cjs \
  --env TEST_SITE_COPY_RUN=1 --env TEST_SITE_DATABASE_URL="$TEST_SITE_DATABASE_URL" --env TEST_SITE_PEOPLE="$TEST_SITE_PEOPLE" > /dev/null

id="$(machine .id)"
for _ in $(seq 1 180); do
  [ "$(machine .state)" = stopped ] && break
  sleep 5
done
sleep 5 # the last log lines trail the exit

flyctl logs --machine "$id" --no-tail | grep -o 'REPORT .*' | sed 's/^REPORT //' | tee report.txt
grep -qx 'result: ok' report.txt
