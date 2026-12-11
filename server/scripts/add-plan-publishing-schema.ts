/**
 * Plan publishing stage (Dec 2026). Dry-run by default; `--apply` executes.
 *
 * Two changes so church staff can publish a Home study plan the way they publish a note (Derek,
 * Dec 10 2026, canvas "How a published study plan reaches the congregation": A):
 *
 *   - `ChurchContentSubmissions.planThreadId`: a submission can be a whole study plan, so a plan
 *     can wait for a pastor's approval ("Send for review") or go out at a set time ("Later").
 *   - The copy guard on `Threads` becomes per place. `Threads_copiedFromThread_unique`
 *     (userId, copiedFromThreadId) allowed one copy of a plan per person, so a plan could go to
 *     one channel only. `Threads_copiedFromThread_space_unique` adds `coalesce(spaceId, '')`.
 *     Shared-link imports always land with spaceId NULL, which the coalesce folds to one value,
 *     so a repeat import is still refused by the database.
 *
 * **Apply before the code that declares the column runs.** Drizzle selects every declared column,
 * so a full-row read of `ChurchContentSubmissions` fails on a database without `planThreadId`.
 *
 * Not purely additive: it drops the old index, after creating the new one, in one transaction.
 * The new index is looser than the old one, so every existing row already satisfies it and the
 * build cannot fail on data. It is built inside the transaction rather than CONCURRENTLY; it is
 * partial on `copiedFromThreadId`, which is set only on imported and published Threads, so the
 * lock on "Threads" is short.
 *
 * Every statement is idempotent, so re-running is a no-op.
 *
 *   npm run plan-publishing:schema         # print the DDL, touch nothing
 *   npm run plan-publishing:schema:apply   # run it
 */
import 'dotenv/config';
import postgres from 'postgres';
import { pathToFileURL } from 'node:url';
import { requireDbTarget } from '../utils/require-db-target';

export const PLAN_PUBLISHING_DDL = [
  `ALTER TABLE "ChurchContentSubmissions" ADD COLUMN IF NOT EXISTS "planThreadId" text`,
  // New guard first, so there is never a moment with no guard at all.
  `CREATE UNIQUE INDEX IF NOT EXISTS "Threads_copiedFromThread_space_unique" ON "Threads" ("userId", "copiedFromThreadId", coalesce("spaceId", '')) WHERE "copiedFromThreadId" IS NOT NULL`,
  `DROP INDEX IF EXISTS "Threads_copiedFromThread_unique"`,
] as const;

export async function runAddPlanPublishingSchema(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<void> {
  const apply = argv.includes('--apply');

  if (!apply) {
    console.log('[plan-publishing:schema] DRY RUN; no database connection opened');
    for (const statement of PLAN_PUBLISHING_DDL) console.log(`${statement};`);
    console.log('[plan-publishing:schema] review, then re-run with --apply');
    return;
  }
  requireDbTarget({ scriptName: 'plan-publishing:schema', writes: true, argv, env });

  const databaseUrl = env.SUPABASE_DIRECT_URL?.trim();
  if (!databaseUrl) {
    throw new Error('SUPABASE_DIRECT_URL must be set (e.g. in .env) to apply');
  }

  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await sql.begin(async (tx) => {
      for (const statement of PLAN_PUBLISHING_DDL) await tx.unsafe(statement);
    });
    console.log(`[plan-publishing:schema] applied ${PLAN_PUBLISHING_DDL.length} idempotent statements`);
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAddPlanPublishingSchema(process.argv.slice(2), process.env).catch((error) => {
    console.error('[plan-publishing:schema] failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
