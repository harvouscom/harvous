/**
 * "Clear all data" clears what the person made and did, and keeps the account.
 *
 * The guard at the bottom is the one that matters over time: every table with a `userId` column
 * is either cleared here or named in KEPT with a reason. Reading history was left behind for
 * months because nothing asked the question when its table was added.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableColumns, getTableName, is, Table } from 'drizzle-orm';

const cleared: string[] = [];
const updates: Array<{ table: string; values: Record<string, unknown> }> = [];
const tombstones: Record<string, string[]> = {};
let fail: { table: string; message: string; code?: string } | null = null;

const rowsByTable: Record<string, Array<{ id: string }>> = {
  Notes: [{ id: 'note_1' }],
  StudyThreadEntries: [{ id: 'reader_highlight' }],
  Threads: [{ id: 'thread_1' }],
};

vi.mock('../../db', async () => {
  const schema = await vi.importActual<Record<string, unknown>>('../../db/schema');
  const ops = await vi.importActual<Record<string, unknown>>('drizzle-orm');
  return {
    ...schema,
    eq: ops.eq,
    db: {
      select: () => ({
        from: (table: Table) => ({ where: async () => rowsByTable[getTableName(table)] ?? [] }),
      }),
      delete: (table: Table) => ({
        where: async () => {
          const name = getTableName(table);
          if (fail?.table === name) throw Object.assign(new Error(fail.message), { code: fail.code });
          cleared.push(name);
        },
      }),
      update: (table: Table) => ({
        set: (values: Record<string, unknown>) => ({
          where: async () => {
            updates.push({ table: getTableName(table), values });
          },
        }),
      }),
    },
  };
});
const cascade = vi.fn(async (_userId: string, _ids: string[]) => {
  cleared.push('Notes');
});
vi.mock('../delete-note-cascade', () => ({ deleteNotesCascadeForUser: cascade }));
vi.mock('../record-search-event', () => ({
  deleteSearchEventsForUser: async () => {
    cleared.push('SearchEvents');
  },
}));
vi.mock('../sync-deletion-log', () => ({
  recordDeletedEntities: async (_userId: string, type: string, ids: string[]) => {
    tombstones[type] = ids;
  },
}));

const { clearUserData } = await import('../clear-user-data');
const schema = await vi.importActual<Record<string, unknown>>('../../db/schema');

beforeEach(() => {
  cleared.length = 0;
  updates.length = 0;
  for (const key of Object.keys(tombstones)) delete tombstones[key];
  fail = null;
  cascade.mockClear();
});

describe('clearUserData', () => {
  it('forgets every chapter read, and the place to continue from', async () => {
    await clearUserData('user_1');
    expect(cleared).toContain('ReadingEvents');
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe('UserMetadata');
    expect(updates[0].values.lastReadPosition).toBeNull();
    // Only the position: the rest of that row is the account's own settings.
    expect(Object.keys(updates[0].values).sort()).toEqual(['lastReadPosition', 'updatedAt']);
  });

  it('clears highlights made while reading, which belong to no note', async () => {
    await clearUserData('user_1');
    expect(cleared).toContain('StudyThreadEntries');
  });

  it('tells other devices what went', async () => {
    await clearUserData('user_1');
    expect(cascade).toHaveBeenCalledWith('user_1', ['note_1']);
    expect(tombstones).toEqual({ note: ['note_1'], studyThread: ['reader_highlight'], thread: ['thread_1'] });
  });

  it('carries on past a table this database does not have', async () => {
    fail = { table: 'ReadingEvents', message: 'relation "ReadingEvents" does not exist', code: '42P01' };
    await clearUserData('user_1');
    expect(cleared).toContain('ReviewItems');
  });

  it('reports a real failure instead of saying everything went', async () => {
    fail = { table: 'ReadingEvents', message: 'connection lost' };
    await expect(clearUserData('user_1')).rejects.toThrow('connection lost');
  });

  /** Left alone on purpose, each with its reason. Anything else with a userId must be cleared. */
  const KEPT: Record<string, string> = {
    // The account, its plan, and how it signs in.
    UserMetadata: 'name, settings and church; only the reading position is cleared',
    AuthEmailAliases: 'sign-in',
    AuthSessions: 'sign-in',
    AuthAccounts: 'sign-in',
    AuthPasskeys: 'sign-in',
    Entitlements: 'the plan they pay for',
    LegalAcknowledgments: 'what they agreed to',
    EmailContacts: 'email choices',
    PushSubscriptions: 'reminder settings',
    ReminderDeliveries: 'stops a reminder being sent twice',
    SupportTickets: 'their conversations with support',
    // Connected apps.
    ConnectorClients: 'connected apps',
    ConnectorApiKeys: 'connected apps',
    ConnectorUsageDays: 'connected apps',
    ConnectorPreferences: 'connected apps',
    // Their place among other people.
    FamilyMembers: 'family membership',
    FamilyRoleRequests: 'family membership',
    ChurchMemberships: 'church membership',
    ChurchMinistryStaff: 'church role',
    ChurchStaff: 'church role',
    ChurchServiceChoices: 'church membership',
    Comments: 'what they said on notes other people own; their own notes take theirs along',
    // Totals and furniture that hold no study.
    UserXP: 'points total',
    UserSeasonalXP: 'points total',
    UserLifetimeXP: 'points total',
    WeeklyStreaks: 'weekly totals',
    NoteTemplates: 'their note layouts',
    UserInboxItems: 'which Harvous items they have seen',
    UserFeaturedItems: 'which Harvous items they have seen',
    DiscoverInstalls: 'which Discover items they have added',
    // Written by the clear itself, for the other devices.
    SyncDeletedEntities: 'the list of what was deleted',
  };

  it('leaves no per-user table undecided', async () => {
    await clearUserData('user_1');
    const perUser = Object.values(schema)
      .filter((value): value is Table => is(value, Table))
      .filter((table) => 'userId' in getTableColumns(table))
      .map((table) => getTableName(table));
    expect(perUser.length).toBeGreaterThan(30);
    expect(perUser.filter((name) => !cleared.includes(name) && !(name in KEPT))).toEqual([]);
    // And nothing is on both sides, or listed for a table that is gone.
    expect(Object.keys(KEPT).filter((name) => cleared.includes(name) || !perUser.includes(name))).toEqual([]);
  });
});
