/**
 * The emailed staff invite, page to team, against a real Postgres. Gated like
 * server/utils/__tests__/church-roster-store.integration.test.ts: ROSTER_TEST_DATABASE_URL, local only.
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
const state = vi.hoisted(() => ({ userId: null as string | null, token: '' }));
vi.mock('../../middleware/auth', async (original) => ({
  ...(await original<typeof import('../../middleware/auth')>()),
  requireAuth: async (c: { json: (body: unknown, status: number) => Response }, next: () => Promise<void>) =>
    state.userId ? next() : c.json({ error: 'Sign in' }, 401),
  getAuthenticatedAuth: () => ({ userId: state.userId }),
}));
vi.mock('@/utils/rate-limit', () => ({ rateLimit: () => (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../../utils/church-staff-invite-email', () => ({
  sendChurchStaffInviteEmail: async ({ token }: { token: string }) => { state.token = token; return true; },
}));

import { db, eq, Churches, UserMetadata } from '../../db';
import { createOwnInvite, createOwnRoster, listOwnMembers } from '../../utils/church-roster-store';
import app from '../church-team-invite';

const run = LOCAL ? describe : describe.skip;
let org = '';
let admin = '';
let joiner = '';
const path = () => `/api/church/team-invite/${state.token}`;

beforeEach(async () => {
  if (!LOCAL) return;
  vi.stubEnv('CHURCH_ROSTER', 'harvous');
  const id = crypto.randomUUID().replaceAll('-', '');
  admin = `user_admin${id}`;
  joiner = `user_joiner${id}`;
  org = await createOwnRoster({ createdByUserId: admin });
  await db.insert(UserMetadata).values([admin, joiner].map((userId) => ({
    id: `m_${userId}`, userId, firstName: userId === admin ? 'Ana' : 'Sam', createdAt: new Date(),
  })) as never);
  await db.insert(Churches).values({ id: `church_${id}`, orgId: org, name: 'Grace Church', city: 'Austin', state: 'TX', createdBy: admin, isActive: true, createdAt: new Date() } as never);
  await createOwnInvite({ orgId: org, emailAddress: 'sam@example.com', inviterUserId: admin, role: 'org:pastor' });
});

run('team invite routes', () => {
  it('shows the invite without the address, joins once, and gives a newcomer their church', async () => {
    state.userId = null;
    const page = await app.request(path());
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(JSON.parse(body)).toEqual({
      church: { name: 'Grace Church', city: 'Austin', state: 'TX' }, role: 'org:pastor', inviterFirstName: 'Ana',
    });
    expect((await app.request(`${path()}/accept`, { method: 'POST' })).status).toBe(401);

    state.userId = joiner;
    const joined = await app.request(`${path()}/accept`, { method: 'POST' });
    expect(await joined.json()).toEqual({ success: true, alreadyStaff: false, churchName: 'Grace Church' });
    expect(await listOwnMembers(org)).toContainEqual({ userId: joiner, role: 'org:pastor' });
    const [meta] = await db.select({ org: UserMetadata.connectedOrgId }).from(UserMetadata).where(eq(UserMetadata.userId, joiner));
    expect(meta?.org).toBe(org);
    expect((await app.request(path())).status).toBe(410);
  });

  it('answers 410 to every token while the setting is off', async () => {
    vi.stubEnv('CHURCH_ROSTER', '');
    expect((await app.request(path())).status).toBe(410);
  });
});
