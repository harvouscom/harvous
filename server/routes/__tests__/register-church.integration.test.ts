/**
 * Registering a church by hand, against a real Postgres. Runs only with ROSTER_TEST_DATABASE_URL,
 * a local, disposable database with the schema pushed; see church-roster-store.integration.test.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.ROSTER_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
    process.env.HARVOUS_ADMIN_SECRET = 'test-secret';
    process.env.CHURCH_ROSTER = 'harvous';
  }
  return local;
});

import { db, eq, Churches, ChurchStaff, UserMetadata } from '../../db';
import app from '../churches';

const RUN = Date.now().toString(36);
const EMAIL = `pastor-${RUN}@example.com`;
const headers = { Authorization: 'Bearer test-secret', 'Content-Type': 'application/json' };
const register = async (body: unknown) => {
  const res = await app.request('/api/admin/churches', { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

(LOCAL ? describe : describe.skip)('registering a church', () => {
  beforeAll(async () => {
    await db.insert(UserMetadata).values({
      id: `m_${RUN}`, userId: `user_${RUN}`, email: EMAIL.toUpperCase(), createdAt: new Date(),
    } as never);
  });

  it('puts the account behind the email in charge, and its page lists them', async () => {
    const made = await register({ name: `Grace ${RUN}`, state: 'IA', adminEmail: ` ${EMAIL} ` });
    expect(made.status).toBe(200);
    const { id, orgId, createdBy } = made.body.church;
    expect(createdBy).toBe(`user_${RUN}`);
    expect(await db.select({ userId: ChurchStaff.userId, role: ChurchStaff.role }).from(ChurchStaff).where(eq(ChurchStaff.orgId, orgId)))
      .toEqual([{ userId: `user_${RUN}`, role: 'org:admin' }]);
    const page = (await (await app.request(`/api/admin/churches/${id}`, { headers })).json()) as any;
    expect(page.staffError).toBeNull();
    expect(page.staff).toMatchObject([{ userId: `user_${RUN}`, role: 'org:admin' }]);
  });

  it('creates nothing without somebody to run it', async () => {
    const name = `Nobody ${RUN}`;
    expect((await register({ name, adminEmail: `no-${EMAIL}` })).body.code).toBe('NO_ACCOUNT_YET');
    expect((await register({ name })).body.code).toBe('ADMIN_REQUIRED');
    expect(await db.select().from(Churches).where(eq(Churches.name, name))).toEqual([]);
  });
});
