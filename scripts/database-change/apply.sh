#!/usr/bin/env bash
#
# Run one file of SQL against the live database, all of it or none of it.
#
#   check  run it and undo it, to see that it would work
#   apply  run it and keep it
#
# Runs on a temporary Fly machine, which has the connection string; see on-machine.sh. Only lines
# starting with REPORT reach the workflow's log, which is public, so errors are reported by their
# code and line and never with their text, which can quote a row.

set -euo pipefail

STEP="${1:?usage: apply.sh check|apply}"
FILE="${CHANGE_FILE:-/change.sql}"

report() { echo "REPORT $*"; }
STAGE='starting'
trap 'if [ $? = 0 ]; then report "result: ok"; else report "result: FAILED while $STAGE; nothing was changed"; fi' EXIT

STAGE='reading the file'
# Without comments, so that a comment can mention what a statement may not do.
sql="$(sed -E 's/--.*$//' "$FILE")"
[ -n "${sql//[[:space:]]/}" ]

# `if`, because `set -e` ignores a command that starts with `!`.
STAGE='checking that it only adds: no DROP, TRUNCATE or DELETE'
if grep -qiE '\b(drop[[:space:]]+(table|column|schema|database|owned)|truncate|delete[[:space:]]+from)\b' <<< "$(tr '\n' ' ' <<< "$sql")"; then exit 1; fi
STAGE='checking that it leaves transactions and psql commands to this script'
if grep -qiE '\b(begin|start[[:space:]]+transaction|commit|end|rollback)[[:space:]]*;|\bconcurrently\b|\\' <<< "$sql"; then exit 1; fi

STAGE='connecting'
# The direct port. 6432 is the pooler.
URL="$(sed -E 's/:6432/:5432/' <<< "${PLANETSCALE_DATABASE_URL:?PLANETSCALE_DATABASE_URL is not set}")"
export PGSSLMODE="${DB_SSLMODE:-verify-full}" PGSSLROOTCERT="${DB_SSLROOTCERT-system}"
db() { psql "$URL" -XAtq -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "$@"; }
tables="SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
columns="SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'"
report "before: $(db -c "$tables") tables, $(db -c "$columns") columns"

STAGE='running it'
case "$STEP" in check) finish=ROLLBACK ;; apply) finish=COMMIT ;; *) false ;; esac
{
  echo 'BEGIN;'
  # Give up rather than make the app wait behind a lock.
  echo "SET LOCAL lock_timeout = '5s';"
  echo 'SET LOCAL client_min_messages = warning;'
  cat "$FILE"
  echo ';'
  echo "SELECT 'REPORT with it: ' || ($tables) || ' tables, ' || ($columns) || ' columns';"
  echo "$finish;"
} | db 2>&1 | sed -E 's/^(psql:[^ ]*|ERROR)/REPORT \1/'

if [ "$STEP" = check ]; then report 'undone: this was only a check'; else report 'kept'; fi
