/**
 * Admin › Emails: write an email to the list, see past ones, and duplicate them.
 *
 *   GET    /api/admin/emails                — drafts and sent, newest first
 *   GET    /api/admin/emails/audience       — how many people these delivery settings would reach
 *   GET    /api/admin/emails/people?q=      — who to see an email as, with their merge tags
 *   POST   /api/admin/emails                — {from}: a draft from a starter, or from another email
 *   GET    /api/admin/emails/:id            — one, to write in
 *   PUT    /api/admin/emails/:id            — save a draft; 409 when another tab saved since
 *   DELETE /api/admin/emails/:id            — a draft only
 *   POST   /api/admin/emails/:id/test       — send it to the admin who asked, and nobody else
 *   POST   /api/admin/emails/:id/send       — {version, people}: to the list, in ten minutes or at its time
 *   POST   /api/admin/emails/:id/stop       — take it back before it goes, or stop the rest of it
 */
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { db, EmailContacts, Emails, UserMetadata, and, desc, eq, or, sql, type SQL } from '../db';
import { getAuthenticatedAuth } from '../middleware/auth';
import { cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';
import { requireHarvousAdmin } from '../utils/harvous-admin';
import { isChild, mayBeEmailed, reaches, tagFacts } from '../utils/email-audience';
import { CannotSend, mailingAddress, sendingProblem, startSending, stopSending } from '../utils/email-sender';
import { isPgUndefinedColumn, isPgUndefinedRelation } from '../utils/pg-undefined-relation';
import { isEmailPicture } from '@/data/email-pictures';
import { emailTagValues } from '@/data/email-tags';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { checkRateLimit } from '@/utils/rate-limit';
import { cleanEmailBody, emailProblems, fillFor, renderEmail, type EmailDraft } from '@/utils/email-blocks';
import { cleanDelivery } from '@/utils/email-delivery';
import { handleAPIError } from '@/utils/error-handling';

const app = new Hono();
/** Until an address is set, the gap shows. */
const NO_ADDRESS = '[Your mailing address]';
/** Cloudflare's daily limit is shared with sign-in codes and parents' notices. */
const TESTS = { maxRequests: 20, windowMs: 86_400_000 };

function failed(c: Context, error: unknown, action: string) {
  const e = handleAPIError(error, { endpoint: '/api/admin/emails', action });
  return isPgUndefinedRelation(error, 'Emails') || isPgUndefinedColumn(error, 'cameBack')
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
  return { subject: line(v.subject), preview: line(v.preview), picture: v.picture as string, body, delivery: cleanDelivery(v.delivery) };
}

/** An email as the admin's screen gets it: how the send is going, but not the ids it runs on. */
const shown = ({ sending, ...email }: typeof Emails.$inferSelect) => ({ ...email, problem: sending?.problem ?? null, stopped: sending?.stopped ?? false });
const one = async (id: string) => (await db.select().from(Emails).where(eq(Emails.id, id)).limit(1))[0];

// Covers `/api/admin/emails` itself too.
app.use('/api/admin/emails/*', async (c, next) => (await requireHarvousAdmin(c)) ?? next());

app.get('/api/admin/emails', async (c) => {
  try {
    const emails = await db
      .select({ id: Emails.id, status: Emails.status, subject: Emails.subject, picture: Emails.picture, sendAt: Emails.sendAt, sentAt: Emails.sentAt, sentTo: Emails.sentTo, opens: Emails.opens, presses: Emails.presses, cameBack: Emails.cameBack, updatedAt: Emails.updatedAt })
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
    const only = (where: SQL) => sql<number>`count(*) filter (where ${where})`.mapWith(Number);
    const [[counts], tags] = await Promise.all([
      db
        .select({
          reached: only(reaches(cleanDelivery(c.req.query()))),
          everyone: only(mayBeEmailed),
          unsubscribed: only(eq(EmailContacts.status, 'unsubscribed')),
          bounced: only(eq(EmailContacts.status, 'bounced')),
          children: only(and(eq(EmailContacts.status, 'subscribed'), isChild)!),
        })
        .from(EmailContacts)
        .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId)),
      db.execute(sql`select distinct jsonb_array_elements_text(${EmailContacts.tags}) as tag from ${EmailContacts} order by tag`),
    ]);
    return c.json({ ...counts, address: mailingAddress() ?? NO_ADDRESS, notReady: sendingProblem(), tags: [...(tags as unknown as Iterable<{ tag: string }>)].map((row) => row.tag) });
  } catch (error) {
    return failed(c, error, 'audience');
  }
});

app.get('/api/admin/emails/people', async (c) => {
  try {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    if (!q) return c.json({ people: [] });
    const has = (value: unknown) => sql`strpos(lower(coalesce(${value}, '')), ${q}) > 0`;
    const rows = await db
      .select({ id: EmailContacts.id, email: EmailContacts.email, lastName: EmailContacts.lastName, ...tagFacts })
      .from(EmailContacts)
      .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
      .where(and(mayBeEmailed, or(has(EmailContacts.email), has(sql`concat_ws(' ', ${EmailContacts.firstName}, ${EmailContacts.lastName})`))))
      .orderBy(EmailContacts.firstName, EmailContacts.id)
      .limit(6);
    return c.json({
      people: rows.map((row) => ({ id: row.id, name: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email, email: row.email, values: emailTagValues(row) })),
    });
  } catch (error) {
    return failed(c, error, 'people');
  }
});

app.post('/api/admin/emails', async (c) => {
  try {
    const { from } = (await c.req.json().catch(() => ({}))) as { from?: unknown };
    const source = typeof from !== 'string' ? undefined : EMAIL_STARTERS.find((s) => s.id === from) ?? (await one(from));
    const draft = source && readDraft(source);
    // A copy goes out at its own time.
    if (draft) draft.delivery.at = null;
    if (!draft) return c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
    const now = new Date();
    const row: typeof Emails.$inferInsert = { id: `eml_${randomUUID()}`, status: 'draft', ...draft, version: 1, sentAt: null, sentTo: null, createdAt: now, updatedAt: now };
    await db.insert(Emails).values(row);
    return c.json({ email: row });
  } catch (error) {
    return failed(c, error, 'create');
  }
});

app.get('/api/admin/emails/:id', async (c) => {
  try {
    const email = await one(c.req.param('id'));
    return email ? c.json({ email: shown(email) }) : c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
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
    const [me] = await db
      .select({ email: EmailContacts.email, ...tagFacts })
      .from(EmailContacts)
      .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
      .where(eq(EmailContacts.userId, userId))
      .limit(1);
    if (!me) return c.json({ error: 'Your own address isn’t on the list, so there’s nowhere to send a test.', code: 'NO_ADDRESS' }, 400);
    if (!checkRateLimit(null, 'admin-email:test', TESTS, 'all').allowed) return c.json({ error: 'That’s all the tests for today.', code: 'TRY_LATER' }, 429);

    const out = renderEmail(email, { unsubscribeUrl: 'https://harvous.com/newsletter/', address: mailingAddress() ?? NO_ADDRESS }, fillFor(emailTagValues(me)));
    const replyTo = cleanDelivery(email.delivery).replyTo;
    const result = await sendCloudflareEmail(mail, { to: me.email, ...out, ...(replyTo ? { replyTo } : {}), subject: `Test: ${out.subject}` });
    if (!result.ok) {
      console.error('[admin-emails] test failed', result.status, result.code);
      return c.json({ error: 'The test could not be sent.', code: 'SEND_FAILED' }, 502);
    }
    return c.json({ to: me.email });
  } catch (error) {
    return failed(c, error, 'test');
  }
});

/** Send and stop: a reason in words when it can't be done. */
async function act(c: Context, action: string, run: (email: typeof Emails.$inferSelect) => Promise<unknown>) {
  try {
    const email = await one(c.req.param('id')!);
    if (!email) return c.json({ error: 'That email isn’t there any more.', code: 'NOT_FOUND' }, 404);
    await run(email);
    return c.json({ email: shown((await one(email.id)) ?? email) });
  } catch (error) {
    return error instanceof CannotSend ? c.json({ error: error.message, code: error.code }, error.status) : failed(c, error, action);
  }
}

app.post('/api/admin/emails/:id/send', async (c) => {
  const { version, people } = (await c.req.json().catch(() => ({}))) as { version?: unknown; people?: unknown };
  if (!Number.isInteger(version) || !Number.isInteger(people)) return c.json({ error: 'That couldn’t be sent.', code: 'BAD_EMAIL' }, 400);
  return act(c, 'send', (email) => startSending(email, { version: version as number, people: people as number }));
});

app.post('/api/admin/emails/:id/stop', (c) => act(c, 'stop', stopSending));

export default app;
