/**
 * Sends an email to the list. One approval sends one email, once:
 *
 *   draft → preparing → scheduled → sent
 *
 * Preparing hands Resend the people and the email, which takes about a minute. Resend is always
 * asked for a time at least STOP_WINDOW away, so there is always time to stop it. Stopping takes it
 * back to a draft. Every step is a change *from* the state it expects, so two presses, two tabs or a
 * stop halfway through can't send it twice or send it after a stop.
 *
 * What we learn afterwards is totals with no names (Derek, 2027-01-01): see countAfter.
 */
import { randomUUID } from 'node:crypto';
import { db, EmailContacts, Emails, UserMetadata, and, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from '../db';
import { emailTagValues } from '@/data/email-tags';
import { emailProblems, personalFills, renderEmail } from '@/utils/email-blocks';
import { cleanDelivery, deliveryProblems } from '@/utils/email-delivery';
import { isTestSite } from '../test-site';
import { reaches, tagFacts } from './email-audience';
import { peopleStopped } from './email-contacts';
import * as resend from './resend';

export const STOP_WINDOW = 10 * 60_000;
const WEEK = 7 * 86_400_000;
type Email = typeof Emails.$inferSelect;
export type Sending = NonNullable<Email['sending']>;

/** The law wants a mailing address on every mailing. */
export const mailingAddress = () => process.env.EMAIL_MAILING_ADDRESS?.trim() || null;

/** A reason it can't be done, in words for the admin. */
export class CannotSend extends Error {
  constructor(message: string, readonly code = 'NOT_READY', readonly status: 400 | 409 | 502 | 503 = 400) {
    super(message);
  }
}
/** Somebody pressed Stop while it was being prepared. */
class Stopped extends Error {}

/** What sending is missing on this server, or nothing. */
export function sendingProblem(): string | null {
  if (isTestSite()) return 'The test site never emails the list.';
  if (!resend.resendKey()) return 'Resend isn’t set up yet.';
  return mailingAddress() ? null : 'The mailing address isn’t set yet.';
}

const origin = () => (process.env.PUBLIC_APP_ORIGIN?.trim() || 'https://app.harvous.com').replace(/\/$/, '');

const change = (id: string, from: string, attempt: string, to: Partial<Email>) =>
  db
    .update(Emails)
    .set({ ...to, updatedAt: new Date() })
    .where(and(eq(Emails.id, id), eq(Emails.status, from), sql`${Emails.sending}->>'attempt' = ${attempt}`))
    .returning({ id: Emails.id });

/** Approve and begin. `people` is the number the admin was shown; if it has moved they're asked again. */
export async function startSending(email: Email, approved: { version: number; people: number }): Promise<void> {
  const problem = sendingProblem();
  if (problem) throw new CannotSend(problem, 'NOT_SET_UP', 503);
  const delivery = cleanDelivery(email.delivery);
  const [wrong] = [...emailProblems(email), ...deliveryProblems(delivery)];
  if (wrong) throw new CannotSend(wrong);
  const [{ people }] = await db.select({ people: count() }).from(EmailContacts).leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId)).where(reaches(delivery));
  if (!people) throw new CannotSend('Nobody matches who it’s for.');
  if (people !== approved.people) throw new CannotSend(`It now goes to ${people.toLocaleString('en-US')}. Look again, then send.`, 'PEOPLE_CHANGED', 409);

  const attempt = randomUUID();
  const begun = await db
    .update(Emails)
    .set({ status: 'preparing', sending: { attempt }, updatedAt: new Date() })
    .where(and(eq(Emails.id, email.id), eq(Emails.status, 'draft'), eq(Emails.version, approved.version)))
    .returning({ id: Emails.id });
  if (!begun.length) throw new CannotSend('This email was changed somewhere else. Reload to see it.', 'CHANGED', 409);
  void prepare({ ...email, delivery }, attempt).catch((error) => console.error('[email-sender] preparing failed', error));
}

export async function prepare(email: Email, attempt: string, pause?: number): Promise<void> {
  const so: Sending = { attempt };
  const keep = async () => {
    if (!(await change(email.id, 'preparing', attempt, { sending: so })).length) throw new Stopped();
  };
  let sendAt = new Date();
  try {
    const rows = await db
      .select({ id: EmailContacts.id, email: EmailContacts.email, userId: EmailContacts.userId, ...tagFacts })
      .from(EmailContacts)
      .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
      .where(reaches(email.delivery));
    const fills = personalFills(email.body);
    await resend.ensureProperties(fills.keys);
    so.segmentId = await resend.createSegment(`${email.subject} (${email.id})`.slice(0, 200));
    await keep();
    const sentTo = await resend.importPeople(so.segmentId, fills.keys, rows.map((row) => ({ email: row.email, values: fills.valuesFor(emailTagValues(row)) })), pause);
    if (!sentTo) throw new resend.ResendError(0, 'Resend didn’t take any of the people.');

    const counted = `${origin()}/api/e/${email.id}`;
    const out = renderEmail(email, { unsubscribeUrl: '{{{RESEND_UNSUBSCRIBE_URL}}}', address: mailingAddress()! }, fills.fill, { pixel: `${counted}/o.gif`, press: (n) => `${counted}/${n}` });
    so.broadcastId = await resend.createBroadcast({ segment: so.segmentId, name: email.id, from: `${email.delivery.fromName.trim()} <${resend.resendFrom()}>`, replyTo: email.delivery.replyTo, ...out });
    await keep();

    sendAt = new Date(Math.max(Date.now() + STOP_WINDOW, email.delivery.at ? Date.parse(email.delivery.at) : 0));
    await resend.scheduleBroadcast(so.broadcastId, sendAt);
    // Members who had been away a week or more, kept until we count who came back.
    so.quiet = rows.filter((row) => row.userId && (!row.lastActiveAt || Date.now() - new Date(row.lastActiveAt).getTime() > WEEK)).map((row) => row.id);
    if (!(await change(email.id, 'preparing', attempt, { status: 'scheduled', sendAt, sentTo, sending: so })).length) throw new Stopped();
  } catch (error) {
    if (!(error instanceof Stopped)) console.error('[email-sender]', email.id, error instanceof Error ? error.message : error);
    const back = error instanceof Stopped ? undefined : `It didn’t go out. ${error instanceof resend.ResendError ? error.message : 'Something went wrong.'}`;
    if (await takeBack(so)) {
      await change(email.id, 'preparing', attempt, { status: 'draft', sending: back ? { attempt, problem: back } : null });
    } else {
      // Resend may still send it, so it must not look like a draft. Stop is how to try again.
      await db.update(Emails).set({ status: 'scheduled', sendAt, sending: { ...so, problem: 'Resend didn’t answer, so this may still go out. Press Stop to try again.' }, updatedAt: new Date() }).where(and(eq(Emails.id, email.id), sql`coalesce(${Emails.sending}->>'attempt', ${attempt}) = ${attempt}`));
    }
  }
}

/** Undoes what Resend was given. True once it certainly won't go out. */
async function takeBack(so: Sending): Promise<boolean> {
  if (so.broadcastId) {
    try {
      // A broadcast that was never scheduled can't be cancelled, so what counts is how it ends up.
      await resend.cancelBroadcast(so.broadcastId).catch(() => undefined);
      if ((await resend.readBroadcast(so.broadcastId)).status !== 'draft') return false;
    } catch (error) {
      if (!(error instanceof resend.ResendError && error.status === 404)) return false;
    }
    await resend.deleteBroadcast(so.broadcastId).catch(() => undefined);
  }
  if (so.segmentId) await resend.deleteSegment(so.segmentId).catch(() => undefined);
  return true;
}

/** Stop it. Back to a draft if nothing went out; otherwise the rest of it is stopped. */
export async function stopSending(email: Email): Promise<'draft' | 'sent'> {
  const so = email.sending;
  if (!so || (email.status !== 'preparing' && email.status !== 'scheduled')) throw new CannotSend('There’s nothing to stop.', 'NOTHING_TO_STOP', 409);
  if (email.status === 'preparing') {
    // The one preparing it notices, and takes back whatever it had begun.
    if ((await change(email.id, 'preparing', so.attempt, { status: 'draft', sending: null })).length) {
      if (so.broadcastId || so.segmentId) await takeBack(so);
      return 'draft';
    }
    throw new CannotSend('It just got its time. Press Stop again.', 'TRY_AGAIN', 409);
  }
  if (await takeBack(so)) {
    await change(email.id, 'scheduled', so.attempt, { status: 'draft', sendAt: null, sentTo: null, sending: null });
    return 'draft';
  }
  const { status } = await resend.readBroadcast(so.broadcastId!).catch(() => ({ status: '' }));
  if (status === 'canceled' || status === 'sent') {
    await change(email.id, 'scheduled', so.attempt, { status: 'sent', sentAt: email.sendAt, sending: { ...so, problem: undefined, stopped: status === 'canceled' } });
    return 'sent';
  }
  throw new CannotSend('Resend didn’t answer, so it isn’t stopped yet. Try again.', 'NOT_STOPPED', 502);
}

/** Every few minutes: mark what has gone out, and count who came back a week after each one. */
export async function settleEmails(now = new Date()): Promise<void> {
  const due = await db.select().from(Emails).where(and(eq(Emails.status, 'scheduled'), lt(Emails.sendAt, now)));
  for (const email of due) {
    const so = email.sending;
    if (!so?.broadcastId) continue;
    const there = await resend.readBroadcast(so.broadcastId);
    if (there.status !== 'sent') continue;
    const done = await change(email.id, 'scheduled', so.attempt, { status: 'sent', sentAt: email.sendAt, sending: { ...so, problem: undefined } });
    // Resend's plans limit how many groups there can be. This one's work is done.
    if (done.length && so.segmentId) await resend.deleteSegment(so.segmentId).catch((error) => console.warn('[email-sender] group not deleted', error));
  }
  // The server restarted halfway through preparing one. Nobody is working on it any more.
  const left = await db.select().from(Emails).where(and(eq(Emails.status, 'preparing'), lt(Emails.updatedAt, new Date(now.getTime() - 15 * 60_000))));
  for (const email of left) {
    const so = email.sending!;
    if (await takeBack(so)) await change(email.id, 'preparing', so.attempt, { status: 'draft', sending: { attempt: so.attempt, problem: 'It didn’t go out. Harvous restarted while it was getting ready.' } });
  }
  const week = await db.select().from(Emails).where(and(eq(Emails.status, 'sent'), isNull(Emails.cameBack), isNotNull(Emails.sending), lt(Emails.sentAt, new Date(now.getTime() - WEEK))));
  for (const email of week) await countAfter(email);
}

/**
 * Every hour: who unsubscribed, and whose address doesn't work. Resend already leaves them out of
 * every mailing by itself, so this keeps our own list true. Bounces are asked for one mailing at a
 * time, for the week after it: the Resend account also sends for other products, and what happens to
 * their emails is not about this list.
 */
export async function learnWhoStopped(): Promise<void> {
  const asked = new Date();
  await peopleStopped(await resend.everybodyStopped(), 'unsubscribed', asked);
  const recent = await db.select().from(Emails).where(and(eq(Emails.status, 'sent'), isNotNull(Emails.sending)));
  for (const { sending, sentAt } of recent) {
    if (!sending?.broadcastId || !sentAt) continue;
    // "This is spam" is a stop too.
    await peopleStopped(await resend.stoppedBy(sending.broadcastId, 'complained'), 'unsubscribed', sentAt);
    for (const how of ['bounced&bounce_type=permanent', 'suppressed'] as const) await peopleStopped(await resend.stoppedBy(sending.broadcastId, how), 'bounced', sentAt);
  }
}

/** How many of the members who'd been away have been in since. A number is kept; who they are is dropped. */
async function countAfter(email: Email): Promise<void> {
  const quiet = email.sending?.quiet ?? [];
  const [{ back }] = quiet.length
    ? await db
        .select({ back: count() })
        .from(EmailContacts)
        .innerJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
        .where(and(inArray(EmailContacts.id, quiet), gte(UserMetadata.lastActiveAt, email.sentAt!)))
    : [{ back: 0 }];
  await db.update(Emails).set({ away: quiet.length, cameBack: back, sending: null }).where(eq(Emails.id, email.id));
}
