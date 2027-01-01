/** Runs only with AUTH_TEST_DATABASE_URL, like better-auth.integration.test.ts. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.AUTH_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});
const clerkUser = vi.hoisted(() => vi.fn());
vi.mock('@clerk/backend', () => ({ createClerkClient: () => ({ users: { getUser: clerkUser } }) }));
const signedIn = vi.hoisted(() => ({ userId: '' }));
vi.mock('../../middleware/auth', () => ({ getAuth: () => signedIn }));

import { db, AuthEmailAliases, AuthUsers } from '../../db';
import { isHarvousAdmin } from '../../utils/harvous-admin';
import { countPeople, ownPerson } from '../people';

const run = LOCAL ? describe : describe.skip;
let n = 0;
async function person(over: Partial<typeof AuthUsers.$inferInsert> = {}) {
  const id = `user_people${Date.now()}${++n}`;
  const now = new Date();
  const row = { id, name: 'Ruth Moab', firstName: 'Ruth', lastName: 'Moab', email: `${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now, ...over };
  await db.insert(AuthUsers).values(row);
  return row;
}
const context = { req: { header: () => undefined } } as never;

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH', 'on');
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-that-is-long-enough-for-the-check');
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
  vi.stubEnv('HARVOUS_ADMIN_SECRET', '');
  vi.stubEnv('HARVOUS_ADMIN_USER_IDS', '');
  clerkUser.mockReset().mockRejectedValue(new Error('not found'));
});

run('who someone is', () => {
  it('gives every proven address still theirs, the main one first', async () => {
    const ruth = await person();
    const now = new Date();
    await db.insert(AuthEmailAliases).values([
      { email: `kept-${ruth.email}`, userId: ruth.id, createdAt: now },
      { email: `gone-${ruth.email}`, userId: ruth.id, createdAt: now, removedAt: now },
    ]);
    expect(await ownPerson(ruth.id)).toEqual({ name: 'Ruth Moab', email: ruth.email, verifiedEmails: [ruth.email, `kept-${ruth.email}`] });
    expect(await ownPerson('user_nobody')).toBeNull();
    vi.stubEnv('BETTER_AUTH', '');
    expect(await ownPerson(ruth.id)).toBeNull();
  });

  it('lets in an admin Clerk has never heard of, and nobody else', async () => {
    const [admin, other, unproven] = [await person(), await person(), await person({ emailVerified: false })];
    vi.stubEnv('HARVOUS_ADMIN_EMAILS', `${admin.email},${unproven.email}`);
    for (const [who, allowed] of [[admin, true], [other, false], [unproven, false]] as const) {
      signedIn.userId = who.id;
      expect(await isHarvousAdmin(context)).toBe(allowed);
    }
    expect(clerkUser).not.toHaveBeenCalled();
  });

  it('still asks Clerk about someone not brought across', async () => {
    vi.stubEnv('HARVOUS_ADMIN_EMAILS', 'team@example.com');
    clerkUser.mockResolvedValue({ primaryEmailAddressId: 'e', emailAddresses: [{ id: 'e', emailAddress: 'team@example.com' }] });
    signedIn.userId = `user_onlyinclerk${Date.now()}`;
    expect(await isHarvousAdmin(context)).toBe(true);
  });

  it('counts nobody twice while Clerk is still open', async () => {
    const before = (await countPeople(100))!;
    const all = (await countPeople(null))!;
    await person({ importedFromClerkAt: new Date() });
    expect(await countPeople(100)).toBe(before);
    await person();
    expect(await countPeople(100)).toBe(before + 1);
    expect(await countPeople(null)).toBe(all + 2);
    vi.stubEnv('BETTER_AUTH', '');
    expect(await countPeople(100)).toBe(100);
  });
});
