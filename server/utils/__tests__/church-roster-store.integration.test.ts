/**
 * Church staff lists in Harvous's own tables, against a real Postgres.
 *
 * Runs only with ROSTER_TEST_DATABASE_URL pointing at a local, disposable database that has the
 * schema pushed (`SUPABASE_DIRECT_URL=<url> npx drizzle-kit push --force`). Any other host is refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.ROSTER_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});
const mail = vi.hoisted(() => ({ ok: true, tokens: [] as string[] }));
vi.mock('../church-staff-invite-email', () => ({
  sendChurchStaffInviteEmail: async ({ token }: { token: string }) => {
    mail.tokens.push(token);
    return mail.ok;
  },
}));

import { db, eq, ChurchStaffInvites, ChurchStaffRosters, UserMetadata } from '../../db';
import * as store from '../church-roster-store';

const run = LOCAL ? describe : describe.skip;
const RUN = Date.now().toString(36);
let seq = 0;
let org = '';

const clerk = (members: Array<{ userId: string; role: string }> = [], emails: string[] = []) => ({
  members: vi.fn(async () => members),
  invites: vi.fn(async () => emails.map((emailAddress, i) => ({
    id: `orginv_${i}`, emailAddress, role: 'org:pastor', status: 'pending', createdAt: Date.now(),
  }))),
});
const invite = (emailAddress: string) => store.createOwnInvite({ orgId: org, emailAddress, inviterUserId: 'user_admin' });

beforeEach(() => {
  org = `org_${RUN}${++seq}`;
  mail.ok = true;
  mail.tokens = [];
  store.__resetOwnRosterCache();
});

run('church roster store', () => {
  it('copies a church once, even when two requests arrive together', async () => {
    const source = clerk([{ userId: 'user_admin', role: 'org:admin' }, { userId: 'user_a', role: 'org:member' }], ['Sam@Example.com', 'sam@example.com']);
    await Promise.all([store.ensureOwnRoster(org, source), store.ensureOwnRoster(org, source)]);
    expect(await store.listOwnMembers(org)).toHaveLength(2);
    expect((await store.listOwnInvites(org)).map((i) => [i.emailAddress, i.role])).toEqual([['sam@example.com', 'org:pastor']]);

    // A later restart must not bring back someone removed here but still in Clerk.
    await store.removeOwnMember(org, 'user_a');
    store.__resetOwnRosterCache();
    const later = clerk([{ userId: 'user_a', role: 'org:member' }]);
    await store.ensureOwnRoster(org, later);
    expect(later.members).not.toHaveBeenCalled();
    expect((await store.listOwnMembers(org)).map((m) => m.userId)).toEqual(['user_admin']);
  });

  it('copies nothing when Clerk cannot be read', async () => {
    const down = { ...clerk(), members: async () => { throw new Error('clerk down'); } };
    await expect(store.ensureOwnRoster(org, down)).rejects.toThrow('clerk down');
    expect(await store.isOwnRoster(org)).toBe(false);
  });

  it('invites, joins once with the emailed token, and changes roles', async () => {
    await store.ensureOwnRoster(org, clerk([{ userId: 'user_admin', role: 'org:admin' }]));
    await invite(' New@Example.com ');
    await expect(invite('new@example.com')).rejects.toThrow('already has an invite');
    const token = mail.tokens[0]!;
    const row = (await store.findOwnInviteByToken(token))!;
    expect(row.email).toBe('new@example.com');
    expect(row.tokenHash).not.toContain(token);
    expect(await store.acceptOwnInvite(row.id, 'user_new')).toBe('joined');
    expect(await store.acceptOwnInvite(row.id, 'user_other')).toBe('gone');
    expect(await store.findOwnInviteByToken(token)).toBeNull();
    await store.setOwnMemberRole(org, 'user_new', 'org:pastor');
    expect(await store.listOwnMembers(org)).toContainEqual({ userId: 'user_new', role: 'org:pastor' });
  });

  it('refuses staff, cancelled, expired and unsent invites', async () => {
    const userId = `user_staff_${org}`;
    await db.insert(UserMetadata).values({ id: `m_${org}`, userId, email: `Staff-${org}@example.com`, createdAt: new Date() } as never);
    await store.ensureOwnRoster(org, clerk([{ userId, role: 'org:member' }]));
    await expect(invite(`staff-${org}@example.com`)).rejects.toThrow('already on your team');

    const cancelled = await invite('b@example.com');
    await store.revokeOwnInvite(org, cancelled.id);
    expect(await store.findOwnInviteByToken(mail.tokens.at(-1)!)).toBeNull();

    const lapsed = await invite('c@example.com');
    await db.update(ChurchStaffInvites).set({ expiresAt: new Date(0) }).where(eq(ChurchStaffInvites.id, lapsed.id));
    expect(await store.acceptOwnInvite(lapsed.id, 'user_c')).toBe('gone');
    await expect(invite('c@example.com')).resolves.toBeTruthy();

    mail.ok = false;
    await expect(invite('d@example.com')).rejects.toThrow('couldn’t send');
    expect((await store.listOwnInvites(org)).map((i) => i.emailAddress)).toEqual(['c@example.com']);
  });

  it('gives the last seat to one person', async () => {
    await store.ensureOwnRoster(org, clerk(
      Array.from({ length: 19 }, (_, i) => ({ userId: `user_${i}`, role: 'org:member' })), ['x@example.com', 'y@example.com'],
    ));
    const results = await Promise.all([
      store.acceptOwnInviteFromClerk(org, 'user_x', 'X@example.com'),
      store.acceptOwnInviteFromClerk(org, 'user_y', 'y@example.com'),
    ]);
    expect(results.sort()).toEqual(['full', 'joined']);
    expect(await store.listOwnMembers(org)).toHaveLength(20);
    expect(await store.acceptOwnInviteFromClerk(org, 'user_z', 'nobody@example.com')).toBe('gone');
  });

  it('starts and removes a new church', async () => {
    const id = await store.createOwnRoster({ createdByUserId: 'user_admin' });
    expect(id).toMatch(/^org_[A-Za-z0-9]+$/);
    expect(await store.listOwnMembers(id)).toEqual([{ userId: 'user_admin', role: 'org:admin' }]);
    await store.deleteOwnRoster(id);
    expect(await db.select().from(ChurchStaffRosters).where(eq(ChurchStaffRosters.orgId, id))).toEqual([]);
  });
});
