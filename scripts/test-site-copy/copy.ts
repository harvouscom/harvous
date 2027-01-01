/**
 * Copies the testers' own notes, groups and churches from live Harvous to the private test site
 * (docs/TEST_SITE.md). rules.ts says what is copied.
 *
 * Live is opened read-only. Safe to repeat: a row the test site already has is left alone, so
 * adding a tester never undoes what the others did there.
 *
 * Runs on a temporary Fly machine (on-machine.sh). Only lines starting with REPORT reach the
 * workflow's log, which is public, so they hold counts and never an address or a name.
 */
import postgres from 'postgres';
import { classifyDbTarget } from '@/utils/supabase-project-ref';
import { BLANKED, COPIED } from './rules';

const BATCH = 500;
type Ids = Record<'people' | 'spaces' | 'notes' | 'threads' | 'churches' | 'orgs', string[]>;
/** A connection or a transaction. postgres.js's own type for the second loses its call signature. */
type Queryable = postgres.Sql;

/** `:name` becomes a numbered parameter. */
export function fillIn(condition: string, ids: Ids): { text: string; values: string[][] } {
  const values: string[][] = [];
  const text = condition.replace(/:([a-z]+)/g, (_, name: keyof Ids) => `$${values.push(ids[name])}::text[]`);
  return { text, values };
}

async function findIds(live: Queryable, emails: string[]): Promise<Ids> {
  const pick = async (query: string, values: unknown[]) => (await live.unsafe(query, values as never[])).map((row) => row.id as string);
  // An address can have an old account besides the one in use, and the test site allows one: take the
  // one that wrote last.
  const people = await pick(
    `SELECT DISTINCT ON (lower(u."email")) u."userId" AS id FROM "UserMetadata" u WHERE lower(u."email") = ANY($1::text[])
     ORDER BY lower(u."email"), (SELECT max(n."createdAt") FROM "Notes" n WHERE n."userId" = u."userId") DESC NULLS LAST, u."createdAt" DESC`, [emails]);
  if (people.length !== emails.length) throw new Error(`${emails.length} addresses matched ${people.length} accounts`);
  const spaces = await pick(
    `SELECT "id" FROM "Spaces" WHERE ("userId" = ANY($1::text[])
       OR "id" IN (SELECT "spaceId" FROM "SpaceMemberships" WHERE "userId" = ANY($1::text[])))
       AND "id" NOT IN (SELECT "homeSpaceId" FROM "FamilyChildren" WHERE "homeSpaceId" IS NOT NULL)`, [people]);
  const notes = await pick(`SELECT "id" FROM "Notes" WHERE "userId" = ANY($1::text[])`, [people]);
  const threads = await pick(`SELECT "id" FROM "Threads" WHERE "userId" = ANY($1::text[])`, [people]);
  const churches = await pick(
    `SELECT "id" FROM "Churches" WHERE "createdBy" = ANY($1::text[])
       OR "id" IN (SELECT "churchId" FROM "ChurchMemberships" WHERE "userId" = ANY($1::text[]))
       OR "id" IN (SELECT "connectedChurchId" FROM "UserMetadata" WHERE "userId" = ANY($1::text[]))`, [people]);
  const orgs = await pick(`SELECT "orgId" AS id FROM "Churches" WHERE "id" = ANY($1::text[])`, [churches]);
  return { people, spaces, notes, threads, churches, orgs };
}

const columnsOf = async (sql: Queryable, table: string) =>
  (await sql`SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table} AND is_generated = 'NEVER'`).map((row) => row.column_name as string);

async function copyTable(live: Queryable, test: Queryable, table: string, condition: string, ids: Ids): Promise<number | null> {
  // Live can be a step behind the code, and the test site a step ahead of live.
  const there = new Set(await columnsOf(test, table));
  const columns = (await columnsOf(live, table)).filter((name) => there.has(name) && !BLANKED[table]?.includes(name));
  if (columns.length === 0) return null;
  const list = columns.map((name) => `"${name}"`).join(', ');
  const { text, values } = fillIn(condition, ids);
  let added = 0;
  const rows = live.unsafe(`SELECT to_jsonb(t) AS row FROM (SELECT ${list} FROM "${table}" WHERE ${text}) t`, values as never[]);
  for await (const batch of rows.cursor(BATCH)) {
    const result = await test.unsafe(
      `INSERT INTO "${table}" (${list}) SELECT ${list} FROM jsonb_populate_recordset(NULL::"${table}", $1::jsonb) ON CONFLICT DO NOTHING`,
      [test.json(batch.map((item) => item.row)) as never]);
    added += result.count;
  }
  return added;
}

/** Their sign-in, marked as brought from Clerk so the Harvous 4 opening plays for them. */
async function letThemSignIn(live: Queryable, test: Queryable, ids: Ids) {
  await test`INSERT INTO "AuthUsers" ("id", "name", "firstName", "lastName", "email", "emailVerified", "image", "importedFromClerkAt", "createdAt", "updatedAt")
    SELECT "userId", concat_ws(' ', "firstName", "lastName"), "firstName", "lastName", lower("email"), true, "profileImageUrl", now(), "createdAt", now()
    FROM "UserMetadata" WHERE "userId" = ANY(${ids.people}::text[]) ON CONFLICT DO NOTHING`;
  // Of a church's staff, only the testers. Whoever started a church runs it here.
  await test`INSERT INTO "ChurchStaffRosters" ("orgId", "source", "createdAt")
    SELECT "orgId", 'harvous', now() FROM "Churches" WHERE "orgId" = ANY(${ids.orgs}::text[]) ON CONFLICT DO NOTHING`;
  await test`INSERT INTO "ChurchStaff" ("id", "orgId", "userId", "role", "createdAt")
    SELECT gen_random_uuid()::text, "orgId", "createdBy", 'org:admin', now() FROM "Churches"
    WHERE "orgId" = ANY(${ids.orgs}::text[]) AND "createdBy" = ANY(${ids.people}::text[]) ON CONFLICT DO NOTHING`;
  for (const { orgId, userId, role } of await live`SELECT "orgId", "userId", "role" FROM "ChurchStaff"
    WHERE "orgId" = ANY(${ids.orgs}::text[]) AND "userId" = ANY(${ids.people}::text[])`) {
    await test`INSERT INTO "ChurchStaff" ("id", "orgId", "userId", "role", "createdAt")
      VALUES (gen_random_uuid()::text, ${orgId}, ${userId}, ${role}, now()) ON CONFLICT DO NOTHING`;
  }
}

export async function copyTesters(live: postgres.Sql, test: postgres.Sql, emails: string[], report: (line: string) => void) {
  await live.begin('isolation level repeatable read read only', async (fromTx) => {
    const from = fromTx as unknown as Queryable;
    const ids = await findIds(from, emails);
    report(`testers: ${ids.people.length}, groups: ${ids.spaces.length}, notes: ${ids.notes.length}, churches: ${ids.churches.length}`);
    await test.begin(async (toTx) => {
      const to = toTx as unknown as Queryable;
      for (const [table, condition] of Object.entries(COPIED)) {
        const added = await copyTable(from, to, table, condition, ids);
        report(`${table}: ${added === null ? 'not on both sides' : `${added} added`}`);
      }
      await letThemSignIn(from, to, ids);
    });
  });
}

/** The direct port: the pooler can't hold a transaction's settings. */
const direct = (url: string) => url.replace(':6432', ':5432').replace(/sslrootcert=[^&]*&?/, '');

async function main() {
  const report = (line: string) => console.log(`REPORT ${line}`);
  const from = process.env.PLANETSCALE_DATABASE_URL ?? '';
  const to = process.env.TEST_SITE_DATABASE_URL ?? '';
  const emails = [...new Set((process.env.TEST_SITE_PEOPLE ?? '').split(/[\s,]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (classifyDbTarget(from).kind !== 'production') return report('result: FAILED, the source is not live Harvous');
  if (classifyDbTarget(to).kind !== 'other') return report('result: FAILED, the destination is live Harvous or unknown');
  if (emails.length === 0) return report('result: FAILED, no testers are listed');
  const live = postgres(direct(from), { max: 1, onnotice: () => {} });
  const test = postgres(direct(to), { max: 1, onnotice: () => {} });
  try {
    await copyTesters(live, test, emails, report);
    report('result: ok');
  } catch (error) {
    // A database error's message can quote a row, so only its code is shown.
    const code = (error as { code?: string }).code;
    report(`result: FAILED, nothing was copied (${code ?? (error instanceof Error && /^\d+ addresses/.test(error.message) ? error.message : 'unexpected')})`);
  } finally {
    await Promise.all([live.end(), test.end()]);
  }
}

if (process.env.TEST_SITE_COPY_RUN === '1') void main();
