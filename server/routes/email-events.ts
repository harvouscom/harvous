/**
 * What comes back after an email goes out.
 *
 *   GET  /api/e/:id/o.gif        — the email's pictures were shown: one more open
 *   GET  /api/e/:id/:n           — a button was pressed: one more press, then on to where it goes
 *   POST /api/webhooks/resend    — somebody unsubscribed, or their address doesn't work
 *
 * The first two are totals, with no names (Derek, 2027-01-01). Everybody's copy has the same
 * address in it, so there is nothing here to tell one person from another. Never add anything.
 */
import { Hono } from 'hono';
import { db, Emails, and, eq, ne, sql } from '../db';
import { emailPresses, cleanEmailBody } from '@/utils/email-blocks';
import { personStopped } from '../utils/email-contacts';
import { resendFrom, resendSigned } from '../utils/resend';

const app = new Hono();
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const quietly = (error: unknown) => console.error('[email-events]', error instanceof Error ? error.message : error);

app.get('/api/e/:id/o.gif', async (c) => {
  if (c.req.method === 'GET') {
    await db.update(Emails).set({ opens: sql`${Emails.opens} + 1` }).where(and(eq(Emails.id, c.req.param('id')), ne(Emails.status, 'draft'))).catch(quietly);
  }
  return c.body(GIF, 200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' });
});

app.get('/api/e/:id/:n{[0-9]+}', async (c) => {
  const where = and(eq(Emails.id, c.req.param('id')), ne(Emails.status, 'draft'));
  const [email] = await db.select({ body: Emails.body }).from(Emails).where(where).limit(1).catch((error) => (quietly(error), []));
  const to = email && emailPresses(cleanEmailBody(email.body))[Number(c.req.param('n'))];
  if (to && c.req.method === 'GET') await db.update(Emails).set({ presses: sql`${Emails.presses} + 1` }).where(where).catch(quietly);
  c.header('Cache-Control', 'no-store');
  // Somebody pressed a button in an email from us. They land somewhere, whatever went wrong here.
  return c.redirect(to ?? 'https://app.harvous.com/', 302);
});

app.post('/api/webhooks/resend', async (c) => {
  const body = await c.req.text();
  if (!resendSigned(c.req.raw.headers, body)) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
  const { type, created_at, data = {} } = JSON.parse(body) as { type?: string; created_at?: string; data?: { email?: string; unsubscribed?: boolean; from?: string; to?: string[]; bounce?: { type?: string } } };
  const when = new Date(created_at ?? Date.now());
  // The Resend account is shared with Derek's other products. What happens to their emails is not about this list.
  const ours = Boolean(data.from?.toLowerCase().includes(resendFrom().toLowerCase()));
  const stop = (emails: Array<string | undefined>, status: 'unsubscribed' | 'bounced') => Promise.all(emails.map((email) => email && personStopped(email, status, when)));
  if (type === 'contact.updated' && data.unsubscribed === true) await stop([data.email], 'unsubscribed');
  // "This is spam" is a stop too.
  if (ours && type === 'email.complained') await stop(data.to ?? [], 'unsubscribed');
  // A full inbox isn't a dead address, so only the permanent kind counts.
  if (ours && (type === 'email.suppressed' || (type === 'email.bounced' && data.bounce?.type === 'Permanent'))) await stop(data.to ?? [], 'bounced');
  return c.json({ ok: true });
});

export default app;
