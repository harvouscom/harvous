/**
 * Sending to the list, against a real Postgres and a pretend Resend. Same guard as
 * storage-migration.integration.test.ts: only a local, disposable MOVE_TEST_DATABASE_URL.
 */
import { Blob as NodeBlob } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.MOVE_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});

import { eq, like } from 'drizzle-orm';
import { db } from '../../db/client';
import { EmailContacts, Emails, UserMetadata } from '../../db/schema';
import emailEvents from '../../routes/email-events';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { DEFAULT_DELIVERY } from '@/utils/email-delivery';
import { settleEmails, startSending, stopSending } from '../email-sender';

const run = LOCAL ? describe : describe.skip;
const RUN = Date.now().toString(36);
const ID = `eml_${RUN}`;
const DAY = 86_400_000;
const SECRET = Buffer.from('webhook').toString('base64');

/** Just enough of Resend: one broadcast, and everything it was asked. */
const resend = { asked: [] as string[], csv: '', broadcast: null as null | { status: string; html: string }, down: '', hold: null as null | Promise<void> };
async function pretend(url: string, init: { method: string; body?: FormData | string }) {
  const path = url.replace('https://api.resend.com', '');
  const ask = `${init.method} ${path}`;
  resend.asked.push(ask);
  if (resend.down && ask.includes(resend.down)) return Response.json({ message: 'Nope' }, { status: 500 });
  if (path.startsWith('/contact-properties')) return Response.json({ data: [], id: 'p' });
  if (ask === 'POST /segments') return Response.json({ id: 'seg' });
  if (ask === 'POST /contacts/imports') {
    resend.csv = await ((init.body as unknown as Map<string, Blob>).get('file') as Blob).text();
    await resend.hold;
    return Response.json({ id: 'imp' });
  }
  if (path === '/contacts/imports/imp') return Response.json({ status: 'completed', counts: { created: resend.csv.split('\r\n').length - 1, updated: 0 } });
  if (ask === 'POST /broadcasts') {
    resend.broadcast = { status: 'draft', html: JSON.parse(init.body as string).html };
    return Response.json({ id: 'bro' });
  }
  const b = resend.broadcast;
  if (path.startsWith('/broadcasts/bro') && b) {
    if (path.endsWith('/send')) b.status = 'scheduled';
    else if (path.endsWith('/cancel')) b.status = b.status === 'queued' ? 'canceled' : b.status === 'scheduled' ? 'draft' : b.status;
    else if (init.method === 'DELETE') resend.broadcast = null;
    return Response.json({ id: 'bro', status: b.status });
  }
  return init.method === 'DELETE' ? Response.json({}) : Response.json({ message: 'Not found' }, { status: 404 });
}

const email = async () => (await db.select().from(Emails).where(eq(Emails.id, ID)))[0];
const status = async (want: string) => {
  await vi.waitFor(async () => expect((await email()).status).toBe(want), { timeout: 5000 });
  return email();
};
const begin = async () => startSending(await email(), { version: 1, people: 3 });
const contact = (who: string) => db.select().from(EmailContacts).where(eq(EmailContacts.id, `${who}_${RUN}`)).then((rows) => rows[0]);

run('sending to the list', () => {
  beforeEach(async () => {
    Object.assign(resend, { asked: [], csv: '', broadcast: null, down: '', hold: null });
    vi.stubGlobal('fetch', pretend);
    // The browser-like Blob the tests run with can't be read back as text.
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('FormData', class extends Map { append(key: string, value: unknown) { this.set(key, value); } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [name, value] of Object.entries({ RESEND_API_KEY: 're_x', RESEND_WEBHOOK_SECRET: `whsec_${SECRET}`, EMAIL_MAILING_ADDRESS: '1 Main St', PUBLIC_APP_ORIGIN: 'https://app.harvous.com' })) vi.stubEnv(name, value);
    const at = new Date(Date.now() - 90 * DAY);
    const people = { away: new Date(Date.now() - 40 * DAY), here: new Date(), none: null, stopped: new Date() };
    for (const [who, lastActiveAt] of Object.entries(people)) {
      const userId = who === 'none' ? null : `user_${who}_${RUN}`;
      if (userId) await db.insert(UserMetadata).values({ id: `um_${who}_${RUN}`, userId, lastActiveAt, createdAt: at } as typeof UserMetadata.$inferInsert);
      await db.insert(EmailContacts).values({ id: `${who}_${RUN}`, email: `${who}.${RUN}@example.com`, userId, firstName: who === 'away' ? 'Ana' : null, status: who === 'stopped' ? 'unsubscribed' : 'subscribed', statusChangedAt: at, source: 'signup', tags: [RUN], createdAt: at, updatedAt: at });
    }
    const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'emailTag', attrs: { tag: 'first_name', fallback: 'friend' } }] }, { type: 'emailButton', attrs: { label: 'Open', href: 'app.harvous.com/x' } }] };
    await db.insert(Emails).values({ id: ID, subject: 'Hello', picture: EMAIL_STARTERS[0].picture, body, delivery: { ...DEFAULT_DELIVERY, withTag: RUN }, createdAt: at, updatedAt: at });
  });
  const clear = async () => {
    await db.delete(Emails).where(eq(Emails.id, ID));
    await db.delete(EmailContacts).where(like(EmailContacts.id, `%_${RUN}`));
    await db.delete(UserMetadata).where(like(UserMetadata.id, `um_%_${RUN}`));
  };
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await clear();
  });
  afterAll(clear);

  it('hands over the people it reaches and nobody else, at least ten minutes ahead', async () => {
    await begin();
    const done = await status('scheduled');
    expect(done.sentTo).toBe(3);
    expect(done.sendAt!.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(resend.csv.split('\r\n').sort()).toEqual(['"email","fill_1"', `"away.${RUN}@example.com","Ana"`, `"here.${RUN}@example.com","friend"`, `"none.${RUN}@example.com","friend"`].sort());
    expect(done.sending!.quiet).toEqual([`away_${RUN}`]);
  });

  it('sends once, however many times it’s pressed', async () => {
    const results = await Promise.allSettled([begin(), begin(), begin()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await status('scheduled');
    expect(resend.asked.filter((a) => a === 'POST /broadcasts/bro/send')).toHaveLength(1);
    await expect(begin()).rejects.toThrow('changed somewhere else');
  });

  it('asks again when the number of people has moved, and won’t go without an address', async () => {
    await expect(startSending(await email(), { version: 1, people: 2 })).rejects.toMatchObject({ code: 'PEOPLE_CHANGED' });
    vi.stubEnv('EMAIL_MAILING_ADDRESS', '');
    await expect(begin()).rejects.toMatchObject({ code: 'NOT_SET_UP' });
    vi.stubEnv('EMAIL_MAILING_ADDRESS', '1 Main St');
    vi.stubEnv('HARVOUS_TEST_SITE', 'on');
    await expect(begin()).rejects.toMatchObject({ code: 'NOT_SET_UP' });
    expect(resend.asked).toEqual([]);
  });

  it('goes back to a draft when stopped, and can go again', async () => {
    await begin();
    expect(await stopSending(await status('scheduled'))).toBe('draft');
    expect([resend.broadcast, await email()]).toMatchObject([null, { status: 'draft', sendAt: null, sentTo: null, sending: null }]);
    await begin();
    await status('scheduled');
  });

  it('never goes out when it’s stopped while it’s getting ready', async () => {
    let go = () => {};
    resend.hold = new Promise<void>((done) => (go = done));
    await begin();
    await vi.waitFor(() => expect(resend.csv).not.toBe(''));
    expect(await stopSending(await email())).toBe('draft');
    go();
    await vi.waitFor(() => expect(resend.asked.filter((a) => a === 'DELETE /segments/seg').length).toBeGreaterThan(1));
    expect([resend.broadcast, (await email()).status]).toEqual([null, 'draft']);
    expect(resend.asked).not.toContain('POST /broadcasts/bro/send');
  });

  it('stops the rest of one already going out, and says so', async () => {
    await begin();
    const going = await status('scheduled');
    resend.broadcast!.status = 'queued';
    expect(await stopSending(going)).toBe('sent');
    expect((await email()).sending).toMatchObject({ stopped: true });
  });

  it('says what went wrong and is a draft again', async () => {
    resend.down = 'POST /contacts/imports';
    await begin();
    await vi.waitFor(async () => expect((await email()).sending?.problem).toContain('Nope'));
    expect((await email()).status).toBe('draft');
  });

  it('never looks like a draft when Resend might still send it', async () => {
    resend.down = '/broadcasts/bro';
    await begin();
    const stuck = await status('scheduled');
    expect(stuck.sending!.problem).toContain('may still go out');
    await expect(stopSending(stuck)).rejects.toMatchObject({ code: 'NOT_STOPPED' });
    resend.down = '';
    expect(await stopSending(stuck)).toBe('draft');
  });

  it('counts who came back a week later, then forgets who was counted', async () => {
    await begin();
    await status('scheduled');
    const sentAt = new Date(Date.now() - 1000);
    await db.update(Emails).set({ sendAt: sentAt }).where(eq(Emails.id, ID));
    await settleEmails();
    expect((await email()).status).toBe('scheduled');
    resend.broadcast!.status = 'sent';
    await settleEmails();
    expect(await email()).toMatchObject({ status: 'sent', cameBack: null });
    await db.update(UserMetadata).set({ lastActiveAt: new Date() }).where(eq(UserMetadata.id, `um_away_${RUN}`));
    await settleEmails(new Date(Date.now() + 8 * DAY));
    expect(await email()).toMatchObject({ away: 1, cameBack: 1, sending: null });
  });

  it('counts opens and presses only once it’s on its way, and presses still arrive', async () => {
    const get = (path: string, method = 'GET') => emailEvents.request(`/api/e/${ID}/${path}`, { method });
    await get('o.gif');
    expect((await get('0')).headers.get('location')).toBe('https://app.harvous.com/');
    await begin();
    await status('scheduled');
    expect(resend.broadcast!.html).toContain(`https://app.harvous.com/api/e/${ID}/o.gif`);
    expect((await get('o.gif')).headers.get('content-type')).toBe('image/gif');
    await get('o.gif', 'HEAD');
    expect((await get('0')).headers.get('location')).toBe('https://app.harvous.com/x');
    expect((await get('9')).headers.get('location')).toBe('https://app.harvous.com/');
    expect(await email()).toMatchObject({ opens: 1, presses: 1 });
  });

  it('takes an unsubscribe or a dead address from Resend, but not old news or a full inbox', async () => {
    const hook = (event: object) => {
      const body = JSON.stringify({ created_at: new Date().toISOString(), ...event });
      const time = String(Math.floor(Date.now() / 1000));
      const signature = `v1,${createHmac('sha256', Buffer.from(SECRET, 'base64')).update(`m.${time}.${body}`).digest('base64')}`;
      return emailEvents.request('/api/webhooks/resend', { method: 'POST', body, headers: { 'svix-id': 'm', 'svix-timestamp': time, 'svix-signature': signature } });
    };
    const at = (who: string) => `${who}.${RUN}@example.com`;
    const from = 'Derek from Harvous <hello@news.harvous.com>';
    expect((await emailEvents.request('/api/webhooks/resend', { method: 'POST', body: '{}' })).status).toBe(401);
    await hook({ type: 'email.bounced', data: { from, to: [at('away')], bounce: { type: 'Transient' } } });
    // The same Resend account sends for other products.
    await hook({ type: 'email.complained', data: { from: 'Other <hi@other.example>', to: [at('away')] } });
    await hook({ type: 'contact.updated', created_at: '2020-01-01T00:00:00Z', data: { email: at('away'), unsubscribed: true } });
    expect((await contact('away')).status).toBe('subscribed');
    await hook({ type: 'contact.updated', data: { email: at('away'), unsubscribed: true } });
    await hook({ type: 'email.bounced', data: { from, to: [at('here')], bounce: { type: 'Permanent' } } });
    await hook({ type: 'email.bounced', data: { from, to: [at('stopped')], bounce: { type: 'Permanent' } } });
    expect([(await contact('away')).status, (await contact('here')).status, (await contact('stopped')).status]).toEqual(['unsubscribed', 'bounced', 'unsubscribed']);
  });
});
