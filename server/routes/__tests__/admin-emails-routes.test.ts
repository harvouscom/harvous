/** Admin › Emails: only an admin gets in, and the list is reached only through the sender. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: false, saved: [] as unknown[], reads: [] as unknown[][], sent: [] as Array<{ to: string; subject: string; text: string; replyTo?: string }> }));
vi.mock('../../db', async () => ({
  ...(await vi.importActual<object>('drizzle-orm')),
  ...(await vi.importActual<object>('../../db/schema')),
  db: {
    select: () => {
      const query = { from: () => query, leftJoin: () => query, where: () => query, limit: async () => state.reads.shift() ?? [] };
      return query;
    },
    update: () => ({ set: () => ({ where: () => ({ returning: async () => state.saved }) }) }),
    insert: () => ({ values: async () => undefined }),
  },
}));
vi.mock('../../utils/harvous-admin', () => ({
  requireHarvousAdmin: async (c: { json: (body: unknown, status: number) => Response }) => (state.admin ? null : c.json({ error: 'Unauthorized' }, 401)),
}));
vi.mock('../../middleware/auth', () => ({ getAuthenticatedAuth: () => ({ userId: 'user_admin' }) }));
vi.mock('../../family/cloudflare-email', () => ({
  cloudflareEmailConfig: () => ({}),
  sendCloudflareEmail: async (_: unknown, mail: (typeof state.sent)[number]) => (state.sent.push(mail), { ok: true }),
}));

const { default: app } = await import('../admin-emails');
const { EMAIL_STARTERS } = await import('@/data/email-starters');

beforeEach(() => {
  state.admin = false;
  state.saved = [];
  state.reads = [];
  state.sent = [];
});

const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api/admin/emails${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
const good = { ...EMAIL_STARTERS[1], version: 1 };

describe('admin emails', () => {
  it.each([
    ['GET', ''],
    ['GET', '/audience'],
    ['GET', '/people?q=a'],
    ['POST', ''],
    ['GET', '/e1'],
    ['PUT', '/e1'],
    ['DELETE', '/e1'],
    ['POST', '/e1/test'],
    ['POST', '/e1/send'],
    ['POST', '/e1/stop'],
  ])('%s /api/admin/emails%s refuses anyone who isn’t an admin', async (method, path) => {
    expect((await send(method, path, method === 'GET' ? undefined : good)).status).toBe(401);
  });

  it('starts a draft from a starter', async () => {
    state.admin = true;
    const res = await send('POST', '', { from: EMAIL_STARTERS[1].id });
    expect((await res.json()).email).toMatchObject({ status: 'draft', version: 1, sentAt: null, subject: EMAIL_STARTERS[1].subject });
  });

  it('refuses a save that would overwrite a newer one', async () => {
    state.admin = true;
    const old = await send('PUT', '/e1', good);
    expect([old.status, (await old.json()).code]).toEqual([409, 'CHANGED']);
    state.saved = [{ version: 2 }];
    expect(await (await send('PUT', '/e1', good)).json()).toEqual({ version: 2 });
  });

  it.each([{ picture: '../../secret' }, { body: 'x' }, { subject: 3 }, { version: '1' }])('refuses a wrong shape', async (wrong) => {
    state.admin = true;
    state.saved = [{ version: 2 }];
    expect((await send('PUT', '/e1', { ...good, ...wrong })).status).toBe(400);
  });

  it('sends a test to the signed-in admin and nobody else, whatever is asked', async () => {
    state.admin = true;
    state.reads = [[EMAIL_STARTERS[1]], [{ email: 'admin@example.com', firstName: 'Ana', churchName: null, joinedAt: null, lastActiveAt: null }]];
    const res = await send('POST', '/e1/test', { to: 'somebody@example.com' });
    expect(await res.json()).toEqual({ to: 'admin@example.com' });
    expect(state.sent.map((mail) => mail.to)).toEqual(['admin@example.com']);
    expect(state.sent[0].text).toContain('Hey Ana,');
    expect(state.sent[0].replyTo).toBe('derek@harvous.com');
    expect(state.sent[0].subject).toBe(`Test: ${EMAIL_STARTERS[1].subject}`);
  });

  it('copies the delivery settings when duplicating, but not the time', async () => {
    state.admin = true;
    state.reads = [[{ ...EMAIL_STARTERS[1], delivery: { who: 'members', lastVisit: '30', at: '2030-01-01T00:00:00.000Z' } }]];
    const { email } = await (await send('POST', '', { from: 'eml_1' })).json();
    expect(email.delivery).toMatchObject({ who: 'members', lastVisit: '30', at: null });
  });

  it('won’t send a test that isn’t finished', async () => {
    state.admin = true;
    state.reads = [[{ ...EMAIL_STARTERS[1], subject: '' }]];
    expect((await send('POST', '/e1/test')).status).toBe(400);
    expect(state.sent).toEqual([]);
  });

  it('won’t send to the list without the count that was approved, or before it’s set up', async () => {
    state.admin = true;
    expect((await send('POST', '/e1/send', { version: 1 })).status).toBe(400);
    state.reads = [[{ ...EMAIL_STARTERS[1], id: 'e1', status: 'draft', version: 1 }]];
    const res = await send('POST', '/e1/send', { version: 1, people: 3 });
    expect([res.status, (await res.json()).code]).toEqual([503, 'NOT_SET_UP']);
  });

  it('sends in one place only, to the signed-in admin', () => {
    const source = readFileSync('server/routes/admin-emails.ts', 'utf8');
    expect(source.match(/sendCloudflareEmail\(.*/g)).toEqual([expect.stringContaining('to: me.email')]);
    expect(source).not.toMatch(/resend\.com|api\.resend/i);
  });
});
