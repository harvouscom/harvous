#!/usr/bin/env bash
#
# Move the database from Supabase to PlanetScale (docs/POSTGRES_EXIT.md).
#
# Runs on a temporary Fly machine started by .github/workflows/database-move.yml, because Fly
# already holds both connection strings and nothing else needs to see them.
#
#   check     connect to both databases and describe them; changes nothing
#   practice  copy every table's structure, and the rows of the Bible tables only
#   catch-up  add what the live Supabase database is missing; see catch_up below
#   move      pause saving, copy everything, compare every row; the workflow then switches the API
#   resume    let the old database save again, if the API could not start on the new one
#
# move is the only step that copies anyone's notes or accounts. It leaves Supabase read-only when it
# succeeds, so nothing can be saved to the copy that is being left behind, and undoes that when it
# fails.
#
# Only lines starting with REPORT reach the workflow's log, which is public. Keep them to table
# names, counts and timings.

set -Eeuo pipefail

STEP="${1:?usage: move.sh check|practice|catch-up|move|resume}"

# Scripture and reference data. None of these has a column that names a person.
BIBLE_TABLES=(
  BibleTranslations BibleVerses ScriptureCrossReferences ScriptureTopics ScriptureTopicVerses
  BiblePeople BiblePlaces ScriptureEntityRefs TopicRelations
)

WORK="$(mktemp -d)"
STAGE='starting'

report() { echo "REPORT $*"; }
stage() { STAGE="$1"; report "- $1"; }
PAUSED=''
finish() {
  local code=$? stopped_at="$STAGE"
  # A failed move must not leave the app unable to save.
  if [ "$code" != 0 ] && [ -n "$PAUSED" ]; then resume || report 'the old database is STILL PAUSED: run the resume step'; fi
  rm -rf "$WORK"
  if [ "$code" = 0 ]; then report "result: ok"; else report "result: FAILED while: $stopped_at"; fi
}
trap finish EXIT

# ── connections ───────────────────────────────────────────────────────────────

OLD="${SUPABASE_DIRECT_URL:?SUPABASE_DIRECT_URL is not set}"
NEW="${PLANETSCALE_DATABASE_URL:?PLANETSCALE_DATABASE_URL is not set}"

# PlanetScale offers the same details as a URL, as key=value pairs, and as a psql command.
# libpq takes the first two; reduce the third to the second.
NEW="$(printf '%s' "$NEW" | tr '\n' ' ' | sed -E "s/^[[:space:]]*psql[[:space:]]+//; s/^[[:space:]\"']+//; s/[[:space:]\"']+\$//")"
# 6432 is the pooler, which cannot restore a dump. 5432 is the same database, directly.
NEW="$(printf '%s' "$NEW" | sed -E 's/:6432/:5432/; s/port=6432/port=5432/')"

# The rest of this script deletes tables in NEW, so be certain which database that is.
NEW_HOST_MUST_CONTAIN="${NEW_HOST_MUST_CONTAIN:-.psdb.cloud}"
STAGE='checking that the new database is PlanetScale'
[[ "$NEW" == *"$NEW_HOST_MUST_CONTAIN"* && "$NEW" != *supabase* && "$NEW" != "$OLD" ]]

# Supabase signs its certificate with its own authority, so it can be encrypted but not verified
# here; PlanetScale's can be both.
from_old() { PGSSLMODE="${OLD_SSLMODE:-require}" "$@"; }
to_new() { PGSSLMODE="${NEW_SSLMODE:-verify-full}" PGSSLROOTCERT="${NEW_SSLROOTCERT-system}" "$@"; }

ask_old() { from_old psql "$OLD" -XAtq -v ON_ERROR_STOP=1 "$@"; }
ask_new() { to_new psql "$NEW" -XAtq -v ON_ERROR_STOP=1 "$@"; }

# Once the API is on the new database, that is where people's study is. Nothing here may touch it.
STAGE='checking that Harvous still uses the old database'
[ "${HARVOUS_DATABASE:-supabase}" != planetscale ]

# ── queries ───────────────────────────────────────────────────────────────────

ALL_TABLES="SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1"

# Columns, indexes, constraints and row security, one per line. NOT NULL is left to the column
# lines, because Postgres 18 also lists it as a constraint and earlier versions do not.
STRUCTURE="
  SELECT 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
         || COALESCE(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p')
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
  UNION ALL
  SELECT 'constraint ' || c.relname || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid)
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
   WHERE k.contype <> 'n'
  UNION ALL
  SELECT 'row security ' || c.relname || ' ' || c.relrowsecurity
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')"

# Row count and a fingerprint of every value in every row, whatever order they are stored in.
fingerprint() {
  echo "SET timezone = 'UTC'; SET extra_float_digits = 1;
        SELECT count(*) || ' ' || COALESCE(sum(hashtextextended(t::text, 0)::numeric), 0) FROM public.\"$1\" t"
}

is_bible_table() {
  local table
  for table in "${BIBLE_TABLES[@]}"; do [ "$table" = "$1" ] && return 0; done
  return 1
}

# ── steps ─────────────────────────────────────────────────────────────────────

describe() {
  local version tables size
  for side in old new; do
    version="$("ask_$side" -c 'SHOW server_version')"
    tables="$("ask_$side" -c "$ALL_TABLES" | grep -c . || true)"
    size="$("ask_$side" -c 'SELECT pg_size_pretty(pg_database_size(current_database()))')"
    report "$side database: Postgres $version, $tables tables, $size"
  done
}

# Fails if any table other than the Bible ones holds a row. Before a practice run it protects a
# database that has gone live; after one it proves nobody's data was copied.
assert_nothing_personal() {
  local table tables
  tables="$(ask_new -c "$ALL_TABLES")" # not inside the loop's redirect, where a failure goes unseen
  while read -r table; do
    if [ -z "$table" ] || is_bible_table "$table"; then continue; fi
    if [ "$(ask_new -c "SELECT EXISTS (SELECT 1 FROM public.\"$table\")")" != f ]; then
      report "stopped: $table has rows in the new database"
      return 1
    fi
  done <<< "$tables"
}

clear_new() {
  local table existing
  stage 'clearing the last copy from the new database'
  existing="$(ask_new -c "$ALL_TABLES")"
  while read -r table; do
    if [ -n "$table" ]; then ask_new -c "SET client_min_messages = warning; DROP TABLE public.\"$table\" CASCADE"; fi
  done <<< "$existing"
}

# Supabase's live updates used this function; Cloudflare replaced it. The new database already has a
# public schema.
list_what_to_restore() {
  pg_restore -l "$1" \
    | grep -vE ' FUNCTION public harvous_realtime_topic_allowed|SCHEMA - public|COMMENT - SCHEMA public' > "$WORK/list"
}

compare_structure() {
  stage 'comparing the structure'
  ask_old -c "$STRUCTURE" | LC_ALL=C sort > "$WORK/structure.old"
  ask_new -c "$STRUCTURE" | LC_ALL=C sort > "$WORK/structure.new"
  if ! diff "$WORK/structure.old" "$WORK/structure.new" > "$WORK/structure.diff"; then
    while read -r line; do report "  $line"; done < <(grep '^[<>]' "$WORK/structure.diff" | head -40)
    return 1
  fi
  report "$(grep -c '^column' "$WORK/structure.new") columns, $(grep -c '^index' "$WORK/structure.new") indexes and $(grep -c '^constraint' "$WORK/structure.new") constraints match"
}

# Leaves the row count in ROWS.
compare_rows() {
  local before after
  before="$(ask_old -c "$(fingerprint "$1")")"
  after="$(ask_new -c "$(fingerprint "$1")")"
  if [ "$before" != "$after" ]; then
    report "  $1 differs"
    return 1
  fi
  ROWS="${after%% *}"
}

search_the_bible() {
  stage 'searching the Bible on the new database'
  ask_new -c "EXPLAIN ANALYZE SELECT id FROM public.\"BibleVerses\"
              WHERE to_tsvector('english', text) @@ plainto_tsquery('english', 'shepherd') LIMIT 50" > "$WORK/search"
  grep -q 'idx_bibleverses_fts' "$WORK/search"
  report "  uses the search index, $(grep 'Execution Time' "$WORK/search")"
}

practice() {
  local table tables=()

  stage 'checking that the new database holds nothing but Bible text'
  assert_nothing_personal

  clear_new

  stage 'copying the structure of every table'
  SECONDS=0
  from_old pg_dump -d "$OLD" -Fc --schema-only --schema=public --no-owner --no-privileges -f "$WORK/structure"
  list_what_to_restore "$WORK/structure"
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges -L "$WORK/list" --section=pre-data "$WORK/structure"

  stage 'copying Bible text'
  for table in "${BIBLE_TABLES[@]}"; do tables+=(-t "public.\"$table\""); done
  from_old pg_dump -d "$OLD" -Fc --data-only --no-owner --no-privileges "${tables[@]}" -f "$WORK/rows"
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges --data-only "$WORK/rows"

  stage 'building indexes and constraints'
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges -L "$WORK/list" --section=post-data "$WORK/structure"
  ask_new -c 'ANALYZE'
  report "copied in ${SECONDS}s"

  compare_structure

  stage 'comparing every row of Bible text'
  for table in "${BIBLE_TABLES[@]}"; do
    compare_rows "$table"
    report "  $table: $ROWS rows match"
  done

  search_the_bible

  stage 'checking that nothing personal was copied'
  assert_nothing_personal
  describe
}

# The first practice run found the live database behind server/db/schema.ts. These are the statements
# from add-church-content-schema.ts and add-connector-schema.ts that never ran on it. Each only adds,
# and does nothing if it is already there.
#
# LegalAcknowledgments is missing too, on purpose left out: once it exists, every account is shown
# the "we've updated" notice, so it goes in together with the policy change that names PlanetScale.
catch_up() {
  stage 'adding the missing pieces to the live database'
  # All or nothing, and give up rather than make the app wait behind a lock.
  ask_old -1 <<'SQL'
SET LOCAL lock_timeout = '5s';
SET LOCAL client_min_messages = warning;
ALTER TABLE "ChurchContentSubmissions" ADD COLUMN IF NOT EXISTS "serviceId" text;
ALTER TABLE "ConnectorUsageDays" ADD COLUMN IF NOT EXISTS "notesStarted" integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS "NoteChatOrigins" (
  "noteId" text PRIMARY KEY,
  "userId" text NOT NULL,
  "appName" text NOT NULL,
  "summary" text NOT NULL,
  "passages" text NOT NULL DEFAULT '[]',
  "question" text,
  "createdAt" timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS "NoteChatOrigins_userId" ON "NoteChatOrigins" ("userId");
ALTER TABLE "NoteChatOrigins" ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS "ConnectorPreferences" (
  "userId" text PRIMARY KEY,
  "allowStartNotes" boolean NOT NULL DEFAULT false,
  "updatedAt" timestamptz NOT NULL
);
ALTER TABLE "ConnectorPreferences" ENABLE ROW LEVEL SECURITY;
SQL

  stage 'checking that they are there'
  [ "$(ask_old -c "SELECT count(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND (table_name, column_name) IN (
          ('ChurchContentSubmissions', 'serviceId'), ('ConnectorUsageDays', 'notesStarted'),
          ('NoteChatOrigins', 'noteId'), ('ConnectorPreferences', 'allowStartNotes'))")" = 4 ]
  report '2 tables and 2 columns are in place'
}

# Closes every connection opened before now, because each keeps the setting it started with. That
# includes this script's own: Supabase's pooler hands the same few connections from one client to the
# next, so one left open would go on saving. The API and the pooler reconnect by themselves.
reconnect_old() {
  local since stale left
  since="$(ask_old -c 'SELECT clock_timestamp()')" || return 1
  stale="FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user
           AND backend_type = 'client backend' AND backend_start < '$since'"
  for _ in $(seq 1 30); do
    # Its own connection last, which ends this psql with an error if that one is stale too.
    ask_old -c "SELECT count(pg_terminate_backend(pid)) $stale AND pid <> pg_backend_pid()" \
      -c "SELECT count(pg_terminate_backend(pid)) $stale AND pid = pg_backend_pid()" > /dev/null 2>&1 || true
    left="$(ask_old -c "SELECT count(*) $stale" 2> /dev/null)" || left=unknown
    [ "$left" = 0 ] && return 0
    sleep 1
  done
  report "  connections from before are still open: $left"
  return 1
}

saving_is() { [ "$(ask_old -c 'SHOW transaction_read_only')" = "$1" ]; }

# People can still open and read everything while this is on; saves fail and the app retries them.
pause() {
  stage 'pausing saving on the old database'
  PAUSED=yes
  ask_old -c "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = on', current_database()); END \$\$"
  reconnect_old
  saving_is on
}

resume() {
  stage 'letting the old database save again'
  # This session starts out read-only too, so it has to lift that for itself first.
  ask_old -c 'SET default_transaction_read_only = off' \
    -c "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I RESET default_transaction_read_only', current_database()); END \$\$" || return 1
  reconnect_old || return 1
  saving_is off || return 1
  PAUSED=''
  report 'saving works on the old database'
}

move() {
  local table tables count=0 rows=0

  clear_new

  SECONDS=0
  pause

  stage 'copying everything'
  from_old pg_dump -d "$OLD" -Fc --schema=public --no-owner --no-privileges -f "$WORK/everything"
  list_what_to_restore "$WORK/everything"
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges -L "$WORK/list" "$WORK/everything"
  ask_new -c 'ANALYZE'
  report "copied in ${SECONDS}s"

  compare_structure

  stage 'comparing every row of every table'
  tables="$(ask_old -c "$ALL_TABLES")"
  while read -r table; do
    compare_rows "$table"
    count=$((count + 1)) rows=$((rows + ROWS))
  done <<< "$tables"
  # The total only: this log is public.
  report "all $rows rows in $count tables match"

  search_the_bible
  describe
  stage 'checking that saving is still paused'
  saving_is on
  report "ready to switch, saving paused for ${SECONDS}s so far"
}

if [ ! -e /etc/ssl/certs/ca-certificates.crt ]; then
  STAGE='installing certificates'
  apt-get update -qq > /dev/null && apt-get install -y -qq --no-install-recommends ca-certificates > /dev/null
fi

case "$STEP" in
  check)
    stage 'connecting to both databases'
    describe
    stage 'checking that the new database holds nothing but Bible text'
    assert_nothing_personal
    ;;
  practice) practice ;;
  catch-up) catch_up ;;
  move) move ;;
  resume) resume ;;
  *) STAGE="unknown step $STEP"; exit 1 ;;
esac
