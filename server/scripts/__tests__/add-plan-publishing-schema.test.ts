/**
 * Contract tests for the plan publishing migration: the DDL and `schema.ts` must agree, and the
 * shared-import guard must survive the index swap.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAN_PUBLISHING_DDL, runAddPlanPublishingSchema } from '../add-plan-publishing-schema';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const ddl = () => PLAN_PUBLISHING_DDL.join('\n');

describe('plan publishing migration', () => {
  it('is idempotent', () => {
    for (const statement of PLAN_PUBLISHING_DDL) {
      expect(/IF (NOT )?EXISTS/.test(statement), statement.slice(0, 60)).toBe(true);
    }
  });

  it('drops only the index it replaces, and only after creating the new one', () => {
    const drops = PLAN_PUBLISHING_DDL.filter((s) => /\bDROP\b/i.test(s));
    expect(drops).toEqual(['DROP INDEX IF EXISTS "Threads_copiedFromThread_unique"']);
    const created = PLAN_PUBLISHING_DDL.findIndex((s) => s.includes('"Threads_copiedFromThread_space_unique"'));
    const dropped = PLAN_PUBLISHING_DDL.findIndex((s) => s.startsWith('DROP INDEX'));
    expect(created).toBeGreaterThanOrEqual(0);
    expect(created).toBeLessThan(dropped);
    for (const statement of PLAN_PUBLISHING_DDL) {
      expect(statement).not.toMatch(/\b(TRUNCATE|DELETE|UPDATE|ALTER COLUMN|DROP COLUMN|DROP TABLE)\b/i);
    }
  });

  it('matches the schema: the new guard is per person, source and place, and partial', () => {
    expect(ddl()).toContain(`ON "Threads" ("userId", "copiedFromThreadId", coalesce("spaceId", '')) WHERE "copiedFromThreadId" IS NOT NULL`);
    const schema = source('server/db/schema.ts');
    expect(schema).toContain("uniqueIndex('Threads_copiedFromThread_space_unique')");
    expect(schema).toContain(".on(table.userId, table.copiedFromThreadId, sql`coalesce(${table.spaceId}, '')`)");
    expect(schema).not.toContain("uniqueIndex('Threads_copiedFromThread_unique')");
  });

  it('still refuses a repeat shared-link import, because imports land with spaceId NULL', () => {
    // The coalesce only keeps that guard if the import writes no space. If it ever lands
    // somewhere else, a second click could fork a second copy.
    expect(source('server/routes/shared.ts')).toContain('spaceId: null, userId: auth.userId, isPublic: false,');
  });

  it('adds planThreadId, which the schema declares and the church content stage also creates', () => {
    expect(ddl()).toContain('ALTER TABLE "ChurchContentSubmissions" ADD COLUMN IF NOT EXISTS "planThreadId" text');
    expect(source('server/db/schema.ts')).toContain("planThreadId: text('planThreadId')");
    expect(source('server/scripts/add-church-content-schema.ts')).toContain('"planThreadId" text');
  });

  it('fails a deploy whose database is missing either change', () => {
    const validator = source('server/db/validate-schema.ts');
    expect(validator).toContain("Threads: ['Threads_copiedFromThread_space_unique']");
    expect(validator).toContain("'planThreadId'");
  });

  it('is reachable by name from package.json', () => {
    const pkg = JSON.parse(source('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['plan-publishing:schema']).toContain('add-plan-publishing-schema.ts');
    expect(pkg.scripts['plan-publishing:schema:apply']).toContain('--apply');
  });
});

describe('plan publishing migration runner', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dry-runs without connecting', async () => {
    await runAddPlanPublishingSchema([], {});
    const logged = (console.log as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('DRY RUN');
    expect(logged).toContain('Threads_copiedFromThread_space_unique');
  });

  it('refuses to apply without SUPABASE_DIRECT_URL', async () => {
    await expect(runAddPlanPublishingSchema(['--apply'], {})).rejects.toThrow(/SUPABASE_DIRECT_URL|production/i);
  });
});
