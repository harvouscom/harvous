# Phase D: Supabase Postgres → PlanetScale Postgres (recommended)

**Status: LIVE on PlanetScale since 2026-12-28, 16:44 UTC. Supabase is a read-only copy until it is closed.**
Drafted 2026-08-27, host options redone 2026-12-26. Derek picked PlanetScale that day: one server, the
$5 size, billed through Cloudflare (`harvous`, us-east-1, Postgres 18, disk capped at the included
10 GB, daily backups kept 7 days, one restore tested).

How the move went: 121 tables and 1,647,271 rows, every row compared and equal, copied in 78 seconds
with saving paused for 103. The first try failed before copying anything and undid itself: Supabase's
pooler hands back connections opened before the pause, and those could still save. `move.sh` now closes
every older connection first.

**Left to do:** close Supabase before 12 January 2027; then delete `scripts/database-move`, its
workflow and every `SUPABASE_*` setting, and point the maintenance scripts at `server/db/url.ts`.
Until then, change the live schema as AGENTS.md "Database" says.

Part of
[INFRA_ENDGAME.md](INFRA_ENDGAME.md). Prerequisites: [Phase B](REALTIME_DURABLE_OBJECTS.md)
and [Phase C](STORAGE_R2_MIGRATION.md) complete, so Supabase was *only* Postgres
by the time this ran — no SDK imports, no Realtime RLS, no storage buckets.

Goal (Derek, 2026-12-26): no Supabase bill.

---

## Portability audit (verified via full schema/code sweep, 2026-08-27)

The schema is unusually portable — a legacy of the SQLite/Turso origin
(`docs/WHY_SUPABASE.md`):

- **120 `pgTable` definitions** (2026-12-26; 73 in August) in one file, `server/db/schema.ts`.
  `drizzle-kit push` and `scripts/add-fts-indices.sql` were run against an empty stock Postgres 16
  that day: all 120 tables and the search indexes were created with no Supabase feature needed.
- Column types: ~486 `text`, ~68 `integer`, ~28 `boolean`, 5 `real`,
  timestamps via the `ts()` helper (`timestamptz`, mode date). Since August, two `jsonb` columns and
  one `text[]`. **Zero** enums, uuid columns, generated columns, triggers, extensions,
  materialized views.
- **Quoted mixed-case identifiers** throughout (`"Notes"`, `"userId"`) — any
  tooling that lowercases unquoted identifiers will corrupt the schema; always
  quote.
- Postgres features actually in use:
  - **Full-text search** — `to_tsvector('english', …)` / `plainto_tsquery` /
    `ts_rank` / `@@` at ~10 sites in `server/routes/search.ts` and
    `server/routes/spaces.ts`, with GIN indexes from
    `scripts/add-fts-indices.sql`. Ports verbatim to any Postgres; this is why
    the target must be Postgres, not MySQL/SQLite.
  - Upserts: ~27 `onConflictDoNothing`, ~14 `onConflictDoUpdate`.
  - ~146 raw `` sql`…` `` fragments (coalesce, casts, ordering) — standard PG.
  - `harvous_realtime_topic_allowed` plpgsql — **gone after Phase B.**
- App-table RLS is enabled with **zero policies** (blanket lockout; the server's
  connection bypasses it) via `scripts/run-enable-rls.ts`. Nothing depends on it
  for authorization. On the new host: either re-run the same script for the same
  defense-in-depth or drop the concept — decide and document.
- **No migration history exists.** `drizzle.config.ts` points at `./drizzle`,
  which doesn't exist; the workflow is `drizzle-kit push` + hand-written scripts
  in `server/db/manual/` and `server/scripts/add-*-schema.ts`, guarded by
  `server/db/validate-schema.ts` (`npm run db:check`). The migration therefore
  moves **the live database**, not a migration chain. (Opportunity: introspect
  the new DB into a checked-in baseline migration afterward.)

## Connection surface

- Runtime: `server/db/client.ts` — postgres.js pool on `SUPABASE_DATABASE_URL`
  (Supavisor pooler, port 6543).
- Migrations/DDL: `SUPABASE_DIRECT_URL` (5432).
- ~80 maintenance scripts in `scripts/` + `server/scripts/` read the same env
  vars. The swap is env-var-shaped; consider renaming to `DATABASE_URL` /
  `DIRECT_DATABASE_URL` during the move so the names stop lying, with the old
  names accepted as fallbacks for one release.

## Decision: which host (prices checked 2026-12-26)

| | Monthly | Backups | Notes |
|---|---|---|---|
| **PlanetScale, one server** (recommended) | $5 (512 MB) or $10 (1 GB), 10 GB disk included | every 12 hours, kept 2 days by default, longer is configurable; restore to a point in time from the write log | Created in the Cloudflare dashboard and [billed by Cloudflare](https://developers.cloudflare.com/changelog/post/2026-06-18-planetscale-databases-cloudflare-billing/). No standby: a failed server is an outage until it is replaced |
| PlanetScale, primary + 2 replicas | $15 or $30 | same | Can be switched to later from the one-server plan |
| Neon Launch | ~$19 kept awake at 0.25 CU, plus $0.35/GB | up to 7 days | Separate vendor and bill |
| Fly Managed Postgres | $38 Basic | daily; page does not mention point-in-time | The August estimate of $10–15 no longer exists. The $4 Development plan pauses when idle, stops at 5 GB and has no point-in-time restore |
| Cloudflare D1 | ~$0 | | Not Postgres. See below |

Sources: [PlanetScale pricing](https://planetscale.com/docs/postgres/pricing),
[PlanetScale backups](https://planetscale.com/docs/postgres/backups),
[Neon plans](https://neon.com/docs/introduction/plans), [Fly Postgres](https://docs.fly.io/postgres),
[Fly $4 plan](https://fly.io/changelog/highly-available-managed-postgres-for-4-a-month/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

**Why not D1**, the only database Cloudflare runs itself: it is SQLite. The API has about 128
interactive `db.transaction()` calls and about 98 row or advisory locks, which D1 has no equivalent
for; search is Postgres full-text search; D1 allows 100 bound parameters a query and is reached from
Workers, while the API runs on Fly. That is a rewrite of the save and sync paths to save about $5 a month.

**Check before cutover, whichever host:**

- The size of the production database (`select pg_size_pretty(pg_database_size(current_database()))`).
  Bible translations and commentary are most of it. Over 10 GB costs $0.125/GB, and it decides
  between 512 MB and 1 GB of memory.
- Backup retention raised to at least 7 days, and one restore actually performed.
- The one-server plan includes 10 GB of outgoing data a month, then $0.06/GB. The API is on Fly, so
  every query result counts. Measure a day of it during rehearsal.
- The connection limit, against the pool of 10 in `server/db/client.ts`.
- Code that recognises production by its Supabase project ref and would stop doing so:
  `src/utils/supabase-project-ref.ts` (the guard on maintenance scripts), and through it
  `server/fly.ts` and `server/family/kws.ts` (the child account pilot check).
- PlanetScale would be a new company holding members' and children's data. The privacy policy, the
  children's notice and the security program name today's providers and need updating, with a signed
  data agreement, before cutover.
- Whether anything else is on the same paid Supabase organization, such as Here's My Church, whose
  partner API runs on Supabase functions. The bill is per organization, not per project.

## Playbook (precedent: `scripts/migrate-turso-to-supabase.ts` — read it first)

0. **Practice with Bible text only.** The "Database move to PlanetScale" workflow runs
   `scripts/database-move/move.sh` on a temporary Fly machine: `check` connects to both databases,
   `practice` copies every table's structure and the rows of the nine Bible tables, then compares
   structure, counts and a fingerprint of every row. It refuses to run once the new database holds
   anything else. No notes or accounts move until the privacy policy and the children's notice name
   PlanetScale.
1. **Check the way the API connects.** The workflow's `check` step also runs `driver.mjs`, which uses
   postgres.js with the options from `server/db/url.ts`. PlanetScale's own connection URI does not
   work in postgres.js as given: `sslrootcert` is passed to the server, which refuses the connection.
2. **Before the move:** the privacy policy, the children's notice and the security program name
   PlanetScale and are live; PlanetScale keeps daily backups for 7 days, and one restore was tried.
3. **Move**, with Derek's go-ahead: the workflow's `move` step, with `move everyone` typed in.
   - Supabase goes read-only, so the app still opens and reads; saves fail with a 500, which the app
     retries. The practice copied most of the data in 73 seconds, so expect a few minutes.
   - Everything is copied, then the structure and every row of every table are compared.
   - `HARVOUS_DATABASE=planetscale` is set in Fly, and `/api/health?warm=db` has to say that
     PlanetScale answered. Both connection strings are already in Fly, so nobody handles a password.
   - Any failure up to that point puts the API back on Supabase and lets it save again. If even that
     fails, run the `resume` step.
   - After it, Supabase stays read-only. **There is no automatic way back**: new notes exist only on
     PlanetScale, and going back would lose them.
   - Then an authenticated smoke test and a sync round trip.
4. **Watch the sync watermarks.** `updatedAt` values migrate byte-identical
   with dump/restore, so `/api/sync/changes?since=` cursors held by clients
   remain valid — verify with a device that was offline across the cutover:
   its delta pull must return exactly the writes it missed, and
   `SyncDeletedEntities` tombstones must be intact (count parity).
5. Supabase stays read-only as a fallback copy until just before its next bill (12 January 2027), then
   is closed. Settings that still name it, such as `SUPABASE_*` in Fly and in each `.env`, go then.

## Verification

- `npm run db:check` green against the new host.
- FTS: a search query returns ranked results and `EXPLAIN` shows the GIN index.
- Sync integrity: offline-across-cutover device converges; tombstone counts
  match; no 409 storm in Fly logs.
- Nightly jobs (scheduler + the six GitHub Actions crons) all green on their
  next scheduled run.
- Latency: re-run the n=6 `/api/health?warm=db`-style matrix; a new host
  must not add ms to data-bearing endpoints — record in
  `.claude/agents/engineer.context.md` (per its own note: sell this as
  first-load data readiness, not interaction speed).

## How to execute

Two sessions: (1) rehearsal — provision, restore, validate, confirm the host
on evidence; (2) cutover night with the runbook above open. Read the data-agent
context first; the sync watermark semantics are its invariants.
