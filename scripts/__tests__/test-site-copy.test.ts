/**
 * What the private test site is allowed to receive. The copy itself runs only when
 * COPY_TEST_LIVE_URL and COPY_TEST_SITE_URL name two local, disposable databases with the schema
 * pushed.
 */
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { copyTesters, fillIn } from '../test-site-copy/copy';
import { BLANKED, COPIED, LEFT_BEHIND } from '../test-site-copy/rules';

const tables = new Map(
  Object.values(schema).flatMap((value) => {
    if (!is(value, PgTable)) return [];
    const config = getTableConfig(value);
    return [[config.name, new Set(config.columns.map((column) => column.name))] as const];
  }),
);
const leftBehind = Object.values(LEFT_BEHIND).flat();

describe('the rules', () => {
  it('say something about every table, once', () => {
    expect([...Object.keys(COPIED), ...leftBehind].sort()).toEqual([...tables.keys()].sort());
  });

  it('name only columns that exist', () => {
    for (const [table, condition] of Object.entries(COPIED)) {
      const outer = condition.replace(/\(SELECT.*$/, '');
      for (const [, column] of outer.matchAll(/"(\w+)"/g)) expect(tables.get(table)!.has(column!), `${table}.${column}`).toBe(true);
    }
    for (const [table, columns] of Object.entries(BLANKED)) for (const column of columns) expect(tables.get(table)!.has(column)).toBe(true);
  });

  it('copy nothing with a person in it unfiltered', () => {
    for (const [table, condition] of Object.entries(COPIED)) {
      if (condition === 'true') expect([...tables.get(table)!].filter((name) => /userId|email|authorId/i.test(name)), table).toEqual([]);
    }
  });

  it('number their parameters', () => {
    const ids = { people: ['p'], spaces: ['s'], notes: [], threads: [], churches: [], orgs: [] };
    expect(fillIn('"a" = ANY(:people) AND "b" = ANY(:spaces)', ids)).toEqual({ text: '"a" = ANY($1::text[]) AND "b" = ANY($2::text[])', values: [['p'], ['s']] });
  });
});

const local = (url?: string) => (url && /@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url) ? url : undefined);
const LIVE = local(process.env.COPY_TEST_LIVE_URL);
const SITE = local(process.env.COPY_TEST_SITE_URL);

describe.skipIf(!LIVE || !SITE)('copying', () => {
  const live = postgres(LIVE ?? '', { max: 1, onnotice: () => {} });
  const site = postgres(SITE ?? '', { max: 1, onnotice: () => {} });
  const now = new Date();
  const ids = async (table: string) => (await site.unsafe(`SELECT "id" FROM "${table}" ORDER BY 1`)).map((row) => row.id);

  beforeAll(async () => {
    for (const sql of [live, site]) {
      await sql.unsafe(`TRUNCATE ${[...tables.keys()].map((name) => `"${name}"`).join(', ')} CASCADE`);
    }
    for (const who of ['tester', 'member']) {
      await live`INSERT INTO "UserMetadata" ${live({ id: who, userId: `user_${who}`, email: `${who}@Example.com`, firstName: who, polarCustomerId: `cus_${who}`, createdAt: now })}`;
      await live`INSERT INTO "SpaceMemberships" ${live({ id: who, spaceId: 'group', userId: `user_${who}`, joinedAt: now, createdAt: now })}`;
      await live`INSERT INTO "Notes" ${live({ id: `note_${who}`, title: 't', content: `<p>${who} “quoted” \\ text</p>`, threadId: 'x', spaceId: 'group', userId: `user_${who}`, createdAt: now })}`;
      await live`INSERT INTO "SpaceNotes" ${live({ id: who, spaceId: 'group', noteId: `note_${who}`, addedBy: `user_${who}`, addedAt: now })}`;
    }
    // The tester's old account, under the same address, and a church someone else started.
    await live`INSERT INTO "UserMetadata" ${live({ id: 'old', userId: 'user_old', email: 'tester@example.com', createdAt: now })}`;
    await live`INSERT INTO "Notes" ${live({ id: 'note_old', title: 't', content: 'old', threadId: 'x', spaceId: 'x', userId: 'user_old', createdAt: new Date(0) })}`;
    await live`INSERT INTO "Churches" ${live({ id: 'church2', orgId: 'org2', name: 'D', createdBy: 'user_member', createdAt: now })}`;
    await live`UPDATE "UserMetadata" SET "connectedChurchId" = 'church2' WHERE "id" = 'tester'`;
    await live`INSERT INTO "ChurchStaff" ${live(['tester', 'member'].map((who) => ({ id: who, orgId: 'org2', userId: `user_${who}`, role: 'org:admin', createdAt: now })))}`;
    await live`INSERT INTO "Spaces" ${live([
      { id: 'group', title: 'Group', userId: 'user_member', createdAt: now },
      { id: 'private', title: 'Theirs', userId: 'user_member', createdAt: now },
    ])}`;
    await live`INSERT INTO "Churches" ${live({ id: 'church', orgId: 'org', name: 'C', createdBy: 'user_tester', billingSubscriptionId: 'sub', createdAt: now })}`;
  });
  afterAll(() => Promise.all([live.end(), site.end()]));

  it('brings the tester and their group, and nobody else', async () => {
    const lines: string[] = [];
    await copyTesters(live, site, ['tester@example.com'], (line) => lines.push(line));
    expect(await ids('UserMetadata')).toEqual(['tester']);
    expect(await ids('Notes')).toEqual(['note_tester']);
    expect(await ids('Spaces')).toEqual(['group']);
    expect(await ids('SpaceMemberships')).toEqual(['tester']);
    expect(await ids('SpaceNotes')).toEqual(['tester']);
    expect(await ids('AuthUsers')).toEqual(['user_tester']);
    const [me] = await site`SELECT * FROM "UserMetadata"`;
    expect(me!.polarCustomerId).toBeNull();
    const [church] = await site`SELECT * FROM "Churches" WHERE "id" = 'church'`;
    expect(church!.billingSubscriptionId).toBeNull();
    expect((await site`SELECT "orgId", "userId" FROM "ChurchStaff" ORDER BY 1`).map((row) => [row.orgId, row.userId])).toEqual([['org', 'user_tester'], ['org2', 'user_tester']]);
    const [before] = await live`SELECT "content", "createdAt" FROM "Notes" WHERE "id" = 'note_tester'`;
    expect((await site`SELECT "content", "createdAt" FROM "Notes"`)[0]).toEqual(before);
    expect(lines.join('\n')).not.toMatch(/example|user_/i);
  });

  it('leaves what they did on the test site alone when run again', async () => {
    await site`UPDATE "Notes" SET "content" = 'changed there'`;
    await copyTesters(live, site, ['tester@example.com', 'member@example.com'], () => {});
    expect(await ids('Notes')).toEqual(['note_member', 'note_tester']);
    expect((await site`SELECT "content" FROM "Notes" WHERE "id" = 'note_tester'`)[0]!.content).toBe('changed there');
  });

  it('copies nothing when an address isn’t a member', async () => {
    await expect(copyTesters(live, site, ['nobody@example.com'], () => {})).rejects.toThrow('1 addresses matched 0 accounts');
  });
});
