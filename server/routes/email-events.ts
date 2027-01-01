/**
 * What comes back after an email goes out.
 *
 *   GET  /api/e/:id/o.gif        — the email's pictures were shown: one more open
 *   GET  /api/e/:id/:n           — a button was pressed: one more press, then on to where it goes
 *
 * Totals, with no names (Derek, 2027-01-01). Everybody's copy has the same
 * address in it, so there is nothing here to tell one person from another. Never add anything.
 */
import { Hono } from 'hono';
import { db, Emails, and, eq, ne, sql } from '../db';
import { emailPresses, cleanEmailBody } from '@/utils/email-blocks';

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

export default app;
