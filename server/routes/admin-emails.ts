/**
 * Admin › Emails: write an email to the list, see past ones, and duplicate them.
 *
 *   GET    /api/admin/emails                — drafts and sent, newest first
 *   GET    /api/admin/emails/audience       — how many people each choice would reach
 *   POST   /api/admin/emails                — {from}: a draft from a starter, or from another email
 *   GET    /api/admin/emails/:id            — one, to write in
 *   PUT    /api/admin/emails/:id            — save a draft; 409 when another tab saved since
 *   DELETE /api/admin/emails/:id            — a draft only
 *   POST   /api/admin/emails/:id/test       — send it to the admin who asked, and nobody else
 *
 * Nothing here can email the list. That comes with the Resend sender.
 */
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { db, EmailContacts, Emails, FamilyMembers, and, count, desc, eq, sql } from '../db';
import { getAuthenticatedAuth } from '../middleware/auth';
import { cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';
import { requireHarvousAdmin } from '../utils/harvous-admin';
import { isPgUndefinedRelation } from '../utils/pg-undefined-relation';
import { isEmailPicture } from '@/data/email-pictures';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { checkRateLimit } from '@/utils/rate-limit';
import { cleanEmailBody, emailProblems, renderEmail, type EmailDraft } from '@/utils/email-blocks';
import { handleAPIError } from '@/utils/error-handling';

const app = new Hono();
/** Cloudflare's daily limit is shared with sign-in codes and parents' notices. */
const TESTS = { maxRequests: 20, windowMs: 86_400_000 };

function failed(c: Context, error: unknown, action: string) {
  const e = handleAPIError(error, { endpoint: '/api/admin/emails', action });
  return isPgUndefinedRelation(error, 'Emails')
    ? c.json({ error: 'Emails aren’t set up in the database yet.', code: 'EMAILS_MISSING' }, 503)
    : c.json({ error: e.message, code: e.code }, 500);
}

/** The parts somebody can write, checked. Null when the shape is wrong. */
export function readDraft(value: unknown): EmailDraft | null {
  const v = (value ?? {}) as Record<string, unknown>;
  const body = cleanEmailBody(v.body);
  if (!body || typeof v.subject !== 'string' || typeof v.preview !== 'string' || !isEmailPicture(v.picture)) return null;
  // One line each: a line break in a subject is a broken header.
  const line = (s: string) => s.replace(/\s+/g, ' ').slice(0, 250);
  return { subject: line(v.subject), preview: line(v.preview), picture: v.picture as string, body };
}

const one = async (id: string) => (await db.select().from(Emails).where(eq(Emails.id, id)).limit(1))[0];

// Covers `/api/admin/emails` itself too.
app.use('/api/admin/emails/*', async (c, next) => (await requireHarvousAdmin(c)) ?? next());

app.get('/api/admin/emails', async (c) => {
  try {
    const emails = await db
      .select({ id: Emails.id, status: Emails.status, subject: Emails.subject, picture: Emails.picture, sentAt: Emails.sentAt, sentTo: Emails.sentTo, updatedAt: Emails.updatedAt })
      .from(Emails)
      .orderBy(desc(Emails.updatedAt))
      .limit(500);
    return c.json({ emails });
  } catch (error) {
    return failed(c, error, 'list');
  }
});

app.get('/api/admin/emails/audience', async (c) => {
  try {
    const child = sql`exists (select 1 from ${FamilyMembers} where ${FamilyMembers.userId} = ${EmailContacts.userId} and ${FamilyMembers.role} = 'child')`;
    const only = (where: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${where})`.mapWith(Number);
    const gets = sql`${EmailContacts.status} = 'subscribed' and not ${child}`;
    const [counts] = await db
      .select({
        everyone: only(gets),
        members: only(sql`${gets} and ${EmailContacts.userId} is not null`),
        emailOnly: only(sql`${gets} and ${EmailContacts.userId} is null`),
        unsubscribed: only(sql`${EmailContacts.status} = 'unsubscribed'`),
        bounced: only(sql`${EmailContacts.status} = 'bounced'`),
        children: only(sql`${EmailContacts.status} = 'subscribed' and ${child}`),
        total: count(),
      })
      .from(EmailContacts);
    return c.json({ ...counts, address: mailingAddress() });
  } catch (error) {
    return failed(c, error, 'audience');
  }
});

app.post('/api/admin/emails', async (c) => {
  try {
    const { from } = (await c.req.json().catch(() => ({}))) as { from?: unknown };
    const source = typeof from !== 'string' ? undefined : EMAIL_STARTERS.find((s) => s.id === from) ?? (await one(from));
    const draft = source && readDraft(source);
    if (!draft) return c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
    const now = new Date();
    const row = { id: `eml_${randomUUID()}`, status: 'draft', ...draft, version: 1, sentAt: null, sentTo: null, createdAt: now, updatedAt: now };
    await db.insert(Emails).values(row);
    return c.json({ email: row });
  } catch (error) {
    return failed(c, error, 'create');
  }
});

app.get('/api/admin/emails/:id', async (c) => {
  try {
    const email = await one(c.req.param('id'));
    return email ? c.json({ email }) : c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
  } catch (error) {
    return failed(c, error, 'read');
  }
});

app.put('/api/admin/emails/:id', async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { version?: unknown };
    const draft = readDraft(body);
    if (!draft || !Number.isInteger(body.version)) return c.json({ error: 'That couldn’t be saved.', code: 'BAD_EMAIL' }, 400);
    const version = body.version as number;
    const [saved] = await db
      .update(Emails)
      .set({ ...draft, version: version + 1, updatedAt: new Date() })
      .where(and(eq(Emails.id, c.req.param('id')), eq(Emails.status, 'draft'), eq(Emails.version, version)))
      .returning({ version: Emails.version });
    return saved ? c.json(saved) : c.json({ error: 'This email was changed somewhere else. Reload to see it.', code: 'CHANGED' }, 409);
  } catch (error) {
    return failed(c, error, 'save');
  }
});

app.delete('/api/admin/emails/:id', async (c) => {
  try {
    const gone = await db.delete(Emails).where(and(eq(Emails.id, c.req.param('id')), eq(Emails.status, 'draft'))).returning({ id: Emails.id });
    return gone.length ? c.json({ ok: true }) : c.json({ error: 'Only a draft can be deleted.', code: 'NOT_A_DRAFT' }, 409);
  } catch (error) {
    return failed(c, error, 'delete');
  }
});

app.post('/api/admin/emails/:id/test', async (c) => {
  try {
    const email = await one(c.req.param('id'));
    if (!email) return c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
    const [problem] = emailProblems(email);
    if (problem) return c.json({ error: problem, code: 'NOT_READY' }, 400);
    const mail = cloudflareEmailConfig(process.env);
    if (!mail) return c.json({ error: 'Email is not configured here.', code: 'EMAIL_NOT_CONFIGURED' }, 503);

    const { userId } = getAuthenticatedAuth(c);
    const [me] = await db.select({ email: EmailContacts.email }).from(EmailContacts).where(eq(EmailContacts.userId, userId)).limit(1);
    if (!me) return c.json({ error: 'Your own address isn’t on the list, so there’s nowhere to send a test.', code: 'NO_ADDRESS' }, 400);
    if (!checkRateLimit(null, 'admin-email:test', TESTS, 'all').allowed) return c.json({ error: 'That’s all the tests for today.', code: 'TRY_LATER' }, 429);

    const out = renderEmail(email, { unsubscribeUrl: 'https://harvous.com/newsletter/', address: mailingAddress() });
    const result = await sendCloudflareEmail(mail, { to: me.email, ...out, subject: `Test: ${out.subject}` });
    if (!result.ok) {
      console.error('[admin-emails] test failed', result.status, result.code);
      return c.json({ error: 'The test could not be sent.', code: 'SEND_FAILED' }, 502);
    }
    return c.json({ to: me.email });
  } catch (error) {
    return failed(c, error, 'test');
  }
});

/** The law wants a mailing address on every mailing. Until one is set, the gap shows. */
export const mailingAddress = () => process.env.EMAIL_MAILING_ADDRESS?.trim() || '[Your mailing address]';

export default app;
