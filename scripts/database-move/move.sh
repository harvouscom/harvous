#!/usr/bin/env bash
#
# Practice the database move from Supabase to PlanetScale (docs/POSTGRES_EXIT.md).
#
# Runs on a temporary Fly machine started by .github/workflows/database-move.yml, because Fly
# already holds both connection strings and nothing else needs to see them.
#
#   check     connect to both databases and describe them; changes nothing
#   practice  copy every table's structure, and the rows of the Bible tables only
#   catch-up  add what the live Supabase database is missing; see catch_up below
#
# No step here copies anyone's notes or accounts, and only catch-up writes to Supabase.
#
# Only lines starting with REPORT reach the workflow's log, which is public. Keep them to table
# names, counts and timings.

set -Eeuo pipefail

STEP="${1:?usage: move.sh check|practice|catch-up}"

# Scripture and reference data. None of these has a column that names a person.
BIBLE_TABLES=(
  BibleTranslations BibleVerses ScriptureCrossReferences ScriptureTopics ScriptureTopicVerses
  BiblePeople BiblePlaces ScriptureEntityRefs TopicRelations
)

WORK="$(mktemp -d)"
STAGE='starting'

report() { echo "REPORT $*"; }
stage() { STAGE="$1"; report "- $1"; }
finish() {
  local code=$?
  rm -rf "$WORK"
  if [ "$code" = 0 ]; then report "result: ok"; else report "result: FAILED while: $STAGE"; fi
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

practice() {
  local table existing before after tables=()

  stage 'checking that the new database holds nothing but Bible text'
  assert_nothing_personal

  stage 'clearing the last practice run'
  existing="$(ask_new -c "$ALL_TABLES")"
  while read -r table; do
    if [ -n "$table" ]; then ask_new -c "SET client_min_messages = warning; DROP TABLE public.\"$table\" CASCADE"; fi
  done <<< "$existing"

  stage 'copying the structure of every table'
  SECONDS=0
  from_old pg_dump -d "$OLD" -Fc --schema-only --schema=public --no-owner --no-privileges -f "$WORK/structure"
  # Supabase's live updates used this function; Cloudflare replaced it. The new database already
  # has a public schema.
  pg_restore -l "$WORK/structure" \
    | grep -vE ' FUNCTION public harvous_realtime_topic_allowed|SCHEMA - public|COMMENT - SCHEMA public' > "$WORK/list"
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges -L "$WORK/list" --section=pre-data "$WORK/structure"

  stage 'copying Bible text'
  for table in "${BIBLE_TABLES[@]}"; do tables+=(-t "public.\"$table\""); done
  from_old pg_dump -d "$OLD" -Fc --data-only --no-owner --no-privileges "${tables[@]}" -f "$WORK/rows"
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges --data-only "$WORK/rows"

  stage 'building indexes and constraints'
  to_new pg_restore -d "$NEW" --exit-on-error --no-owner --no-privileges -L "$WORK/list" --section=post-data "$WORK/structure"
  ask_new -c 'ANALYZE'
  report "copied in ${SECONDS}s"

  stage 'comparing the structure'
  ask_old -c "$STRUCTURE" | LC_ALL=C sort > "$WORK/structure.old"
  ask_new -c "$STRUCTURE" | LC_ALL=C sort > "$WORK/structure.new"
  if ! diff "$WORK/structure.old" "$WORK/structure.new" > "$WORK/structure.diff"; then
    while read -r line; do report "  $line"; done < <(grep '^[<>]' "$WORK/structure.diff" | head -40)
    return 1
  fi
  report "$(grep -c '^column' "$WORK/structure.new") columns, $(grep -c '^index' "$WORK/structure.new") indexes and $(grep -c '^constraint' "$WORK/structure.new") constraints match"

  stage 'comparing every row of Bible text'
  for table in "${BIBLE_TABLES[@]}"; do
    before="$(ask_old -c "$(fingerprint "$table")")"
    after="$(ask_new -c "$(fingerprint "$table")")"
    if [ "$before" != "$after" ]; then
      report "  $table differs: ${before%% *} rows before, ${after%% *} after"
      return 1
    fi
    report "  $table: ${after%% *} rows match"
  done

  stage 'searching the Bible on the new database'
  ask_new -c "EXPLAIN ANALYZE SELECT id FROM public.\"BibleVerses\"
              WHERE to_tsvector('english', text) @@ plainto_tsquery('english', 'shepherd') LIMIT 50" > "$WORK/search"
  grep -q 'idx_bibleverses_fts' "$WORK/search"
  report "  uses the search index, $(grep 'Execution Time' "$WORK/search")"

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
  *) STAGE="unknown step $STEP"; exit 1 ;;
esac
