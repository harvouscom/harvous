/** Which side holds a church's staff list: Clerk with CHURCH_ROSTER unset, Harvous with it on. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  loaded: 0,
  ensureOwnRoster: vi.fn(),
  isOwnRoster: vi.fn(async () => true),
  createOwnRoster: vi.fn(async () => 'org_new'),
  deleteOwnRoster: vi.fn(async () => {}),
  listOwnMembers: vi.fn(async () => [{ userId: 'user_own', role: 'org:pastor' }]),
  listOwnInvites: vi.fn(async () => []),
  createOwnInvite: vi.fn(async () => ({ id: 'chinv_1', emailAddress: 'a@b.c', role: 'org:member', status: 'pending', createdAt: 1 })),
  revokeOwnInvite: vi.fn(async () => {}),
  setOwnMemberRole: vi.fn(async () => {}),
  removeOwnMember: vi.fn(async () => {}),
}));
vi.mock('../church-roster-store', () => {
  store.loaded += 1;
  return store;
});

import * as door from '../clerk-org';

const ORG = 'org_abc123';
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify({
    id: 'orginv_1', name: 'Grace', slug: null, email_address: 'a@b.c', role: 'org:member', status: 'pending', created_at: 1,
    data: [], total_count: 0,
  }), { status: 200 }));
  store.ensureOwnRoster.mockReset().mockResolvedValue(true);
  door.invalidateClerkOrgMemberships(ORG);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function everything() {
  await door.fetchClerkOrgMemberships(ORG);
  await door.fetchClerkOrgPendingInvitations(ORG);
  await door.createClerkOrgInvitation({ orgId: ORG, emailAddress: 'a@b.c', inviterUserId: 'user_1' });
  await door.revokeClerkOrgInvitation({ orgId: ORG, invitationId: 'i', requestingUserId: 'user_1' });
  await door.updateClerkOrgMemberRole(ORG, 'user_2', 'org:pastor');
  await door.removeClerkOrgMember(ORG, 'user_2');
  await door.createClerkOrganization({ name: 'Grace', createdByUserId: 'user_1' });
  await door.deleteClerkOrganization(ORG);
}

describe('church roster switch', () => {
  it('unset: every call goes to Clerk and the store is never even loaded', async () => {
    vi.stubEnv('CHURCH_ROSTER', '');
    await everything();
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(store.loaded).toBe(0);
  });

  it('on: no call reaches Clerk', async () => {
    vi.stubEnv('CHURCH_ROSTER', 'harvous');
    await everything();
    expect(fetchMock).not.toHaveBeenCalled();
    for (const fn of [store.listOwnMembers, store.listOwnInvites, store.createOwnInvite, store.revokeOwnInvite,
      store.setOwnMemberRole, store.removeOwnMember, store.createOwnRoster, store.deleteOwnRoster]) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('on, before the tables exist: stays on Clerk', async () => {
    vi.stubEnv('CHURCH_ROSTER', 'harvous');
    store.ensureOwnRoster.mockResolvedValue(false);
    await door.fetchClerkOrgMemberships(ORG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
