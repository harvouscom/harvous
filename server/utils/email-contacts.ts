/**
 * The Harvous email list (`EmailContacts`): who may be emailed, and what we know about them.
 *
 * `personJoinedOrChanged` and `personLeft` are the only things sign-in has to call. They name no
 * sign-in provider: Clerk's webhook calls them now, and Better Auth's hooks can call the same two.
 *
 * The rule everything here keeps: **nothing automatic turns an unsubscribe or a bounce back on.**
 * Not a new sign-up, not a changed email address, not a second import. Only the person can, by
 * asking for the newsletter and pressing the button in the email we send to check (newsletter.ts).
 *
 * Until Audienceful is retired both lists are kept. People still unsubscribe there, so run the
 * import again right before the first mailing from this list.
 */
import { randomUUID } from 'node:crypto';
import { db, EmailContacts, UserMetadata, getTableColumns, and, eq, inArray, isNotNull, lt, ne, or, sql } from '../db';
import { isPgUndefinedRelation } from './pg-undefined-relation';
import { forgetAtResend, welcomeBackAtResend } from './resend';

export type ContactStatus = 'subscribed' | 'unconfirmed' | 'unsubscribed' | 'bounced';
type Contact = typeof EmailContacts.$inferSelect;

export interface Person {
  userId: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  /** Leave out when it isn't known. */
  emailVerified?: boolean;
  /** Where they came from. Only the first one given is kept. */
  signupAttribution?: Record<string, string> | null;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** The status two records of one person leave them with: a stop on either is a stop. */
export function mergedStatus(current: string, other: string): ContactStatus {
  if (current === 'unsubscribed' || other === 'unsubscribed') return 'unsubscribed';
  if (current === 'bounced' || other === 'bounced') return 'bounced';
  return current as ContactStatus;
}

const mergedTags = (...lists: string[][]): string[] => {
  const seen = new Map<string, string>();
  for (const tag of lists.flat().map((t) => t.trim()).filter(Boolean)) {
    if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  }
  return [...seen.values()];
};

/** Adding a tag somebody has under another spelling of its capitals changes nothing. */
export const withTag = (tags: string[], tag: string): string[] => mergedTags(tags, [tag]);
export const withoutTag = (tags: string[], tag: string): string[] => tags.filter((t) => t.toLowerCase() !== tag.trim().toLowerCase());

/** The whole list as a spreadsheet, with everything Audienceful held in one last column. */
export function contactsToCsv(rows: Contact[]): string {
  const cell = (value: unknown): string => {
    let s = value == null ? '' : value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : JSON.stringify(value);
    // People type their own names. A spreadsheet runs a cell that starts like a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['email', 'firstName', 'lastName', 'status', 'statusChangedAt', 'member', 'tags', 'createdAt', 'signupAttribution', 'audienceful'];
  const body = rows.map((r) => [r.email, r.firstName, r.lastName, r.status, r.statusChangedAt, r.userId ? 'yes' : 'no', r.tags.join('; '), r.createdAt, r.signupAttribution, r.audienceful]);
  return [head, ...body].map((row) => row.map(cell).join(',')).join('\r\n');
}

/**
 * What a member's row should say, given the row they had (`mine`) and the row that already holds
 * the address (`there`): the same row, two rows to fold into one, or neither.
 */
export function memberContact(person: Person, mine: Contact | undefined, there: Contact | undefined, now: Date): Contact {
  const email = normalizeEmail(person.email);
  const base = there ?? mine;
  const old = mine && there && mine.id !== there.id ? mine : undefined;

  let status: ContactStatus = base ? mergedStatus(base.status, old?.status ?? base.status) : 'subscribed';
  // A bounce belongs to the address that bounced, not to the person's new one.
  if (status === 'bounced' && there?.status !== 'bounced' && mine?.email !== email) status = 'subscribed';
  // Signing up with a proven address is the confirmation an unconfirmed one was waiting for.
  if (status === 'unconfirmed' && person.emailVerified) status = 'subscribed';

  const sameAddress = base?.email === email;
  return {
    id: base?.id ?? randomUUID(),
    email,
    userId: person.userId,
    firstName: person.firstName || base?.firstName || old?.firstName || null,
    lastName: person.lastName || base?.lastName || old?.lastName || null,
    status,
    statusChangedAt: base && base.status === status ? base.statusChangedAt : now,
    emailVerified: person.emailVerified ?? (sameAddress ? base.emailVerified : null),
    source: base?.source ?? 'signup',
    signupAttribution: old?.signupAttribution ?? base?.signupAttribution ?? person.signupAttribution ?? null,
    tags: mergedTags(base?.tags ?? [], old?.tags ?? []),
    audienceful: base?.audienceful ?? old?.audienceful ?? null,
    createdAt: old && base && old.createdAt < base.createdAt ? old.createdAt : (base?.createdAt ?? now),
    updatedAt: now,
  };
}

/** Somebody signed up, or changed their name or email. Safe to call again with the same facts. */
export async function personJoinedOrChanged(person: Person): Promise<void> {
  const email = normalizeEmail(person.email);
  if (!person.userId || !email) return;
  let left: string | undefined;
  try {
    await db.transaction(async (tx) => {
      // Joining and changing can arrive together. One at a time, for this person and this address.
      for (const key of [person.userId, email].sort()) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
      const rows = await tx.select().from(EmailContacts).where(or(eq(EmailContacts.userId, person.userId), eq(EmailContacts.email, email)));
      const mine = rows.find((row) => row.userId === person.userId);
      const there = rows.find((row) => row.email === email);
      const next = memberContact(person, mine, there, new Date());
      if (mine && mine.id !== next.id) await tx.delete(EmailContacts).where(eq(EmailContacts.id, mine.id));
      if (mine && mine.email !== next.email) left = mine.email;
      const { id, ...values } = next;
      if (rows.some((row) => row.id === id)) await tx.update(EmailContacts).set(values).where(eq(EmailContacts.id, id));
      else await tx.insert(EmailContacts).values(next);
    });
  } catch (error) {
    // Deployed ahead of its table: the import fills in whoever was missed.
    if (isPgUndefinedRelation(error, 'EmailContacts')) return console.warn('[email-contacts] EmailContacts does not exist yet');
    throw error;
  }
  // The address they left behind. Ours is the list, so this can't hold anybody up.
  if (left) await forgetAtResend(left).catch((error) => console.error('[email-contacts] old address still at Resend', error));
}

/**
 * Resend says these people unsubscribed, or their addresses don't work. `when` is the latest moment
 * it can be about: anybody who asked for the emails again after that keeps them.
 */
export async function peopleStopped(emails: string[], status: 'unsubscribed' | 'bounced', when: Date): Promise<void> {
  if (!emails.length) return;
  await db
    .update(EmailContacts)
    .set({ status, statusChangedAt: when, updatedAt: new Date() })
    .where(and(inArray(EmailContacts.email, emails.map(normalizeEmail)), status === 'bounced' ? eq(EmailContacts.status, 'subscribed') : ne(EmailContacts.status, 'unsubscribed'), lt(EmailContacts.statusChangedAt, when)));
}

/** The row for somebody who asked for the newsletter and confirmed it: the one way back from a stop. */
export function newsletterContact(email: string, page: string, have: Contact | undefined, now: Date): Contact {
  return {
    id: have?.id ?? randomUUID(),
    email: normalizeEmail(email),
    userId: have?.userId ?? null,
    firstName: have?.firstName ?? null,
    lastName: have?.lastName ?? null,
    status: 'subscribed',
    statusChangedAt: have?.status === 'subscribed' ? have.statusChangedAt : now,
    emailVerified: true,
    source: have?.source ?? 'newsletter',
    signupAttribution: have?.signupAttribution ?? { page },
    tags: mergedTags(have?.tags ?? [], ['Newsletter']),
    audienceful: have?.audienceful ?? null,
    createdAt: have?.createdAt ?? now,
    updatedAt: now,
  };
}

/** Call only once the person has proved the address is theirs. */
export async function personConfirmedNewsletter(email: string, page: string): Promise<void> {
  const address = normalizeEmail(email);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${address}))`);
    const [have] = await tx.select().from(EmailContacts).where(eq(EmailContacts.email, address)).limit(1);
    const { id, ...values } = newsletterContact(address, page, have, new Date());
    if (have) await tx.update(EmailContacts).set(values).where(eq(EmailContacts.id, id));
    else await tx.insert(EmailContacts).values({ id, ...values });
  });
  await welcomeBackAtResend(address);
}

/** Somebody deleted their account. Their address and everything kept with it goes, here and at Resend. */
export async function personLeft(userId: string): Promise<void> {
  const gone = await db.delete(EmailContacts).where(eq(EmailContacts.userId, userId)).returning({ email: EmailContacts.email });
  for (const { email } of gone) await forgetAtResend(email);
}

// ── Bringing the list over from Audienceful ──

/** A contact as Audienceful's v2 API gives it. */
export interface AudiencefulContact {
  id?: string;
  email: string;
  status?: string;
  tags?: Array<string | { name: string }>;
  extra_data?: Record<string, unknown> | null;
  created_at?: string | null;
  [key: string]: unknown;
}

const STATUS: Record<string, ContactStatus> = {
  active: 'subscribed',
  unconfirmed: 'unconfirmed',
  unsubscribed: 'unsubscribed',
  not_subscribed: 'unsubscribed',
  bounced: 'bounced',
  cleaned: 'bounced',
};

/** An unknown status is never read as a yes. */
export const statusFromAudienceful = (status: string | undefined): ContactStatus => STATUS[status ?? ''] ?? 'unconfirmed';

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** The row a contact becomes, on top of the one we already have for that address. */
export function importedContact(from: AudiencefulContact, have: Contact | undefined, now: Date): Contact {
  const theirs = statusFromAudienceful(from.status);
  // The same answer as last time is old news: they may have asked for the emails again since.
  const nothingNew = have?.audienceful && statusFromAudienceful(text(have.audienceful.status) ?? undefined) === theirs;
  const status = !have ? theirs : nothingNew ? (have.status as ContactStatus) : mergedStatus(have.status, theirs);
  const extra = from.extra_data ?? {};
  const added = from.created_at ? new Date(from.created_at) : now;
  const createdAt = Number.isNaN(added.getTime()) ? now : added;
  return {
    id: have?.id ?? randomUUID(),
    email: normalizeEmail(from.email),
    // Members are matched to their account from our own records, not from this copy.
    userId: have?.userId ?? null,
    firstName: have?.firstName ?? text(extra.first_name),
    lastName: have?.lastName ?? text(extra.last_name),
    status,
    statusChangedAt: have && have.status === status ? have.statusChangedAt : now,
    emailVerified: have?.emailVerified ?? null,
    source: have?.source ?? 'audienceful',
    signupAttribution: have?.signupAttribution ?? null,
    tags: mergedTags(have?.tags ?? [], (from.tags ?? []).map((tag) => (typeof tag === 'string' ? tag : tag.name))),
    audienceful: from,
    createdAt: have && have.createdAt < createdAt ? have.createdAt : createdAt,
    updatedAt: now,
  };
}

export async function fetchAudiencefulContacts(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<AudiencefulContact[]> {
  const all: AudiencefulContact[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ page_size: '500', ...(cursor ? { cursor } : {}) });
    const res = await fetchImpl(`https://api.audienceful.com/v2/people?${query}`, {
      headers: { 'X-Api-Key': apiKey },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Audienceful answered ${res.status}`);
    const page = (await res.json()) as { data?: AudiencefulContact[]; has_more?: boolean; next_cursor?: string | null };
    if (!Array.isArray(page.data)) throw new Error('Audienceful answered without a list of people');
    all.push(...page.data);
    // Half a list would look like a whole one, so a page that promises more must say where.
    if (page.has_more && !page.next_cursor) throw new Error('Audienceful said there is more but not where');
    cursor = page.has_more ? page.next_cursor! : null;
  } while (cursor);
  return all;
}

export interface ImportReport {
  dryRun: boolean;
  /** What Audienceful holds, by its own status names, to compare with its People page. */
  audienceful: { people: number; byStatus: Record<string, number>; tags: Record<string, number>; fields: string[] };
  added: number;
  updated: number;
  /** Accounts Audienceful didn't have. */
  membersAdded: number;
  /** The whole list afterwards, by our status names. In a dry run, as it is now. */
  list: Record<string, number>;
}

/**
 * Copy everybody over from Audienceful, then add any account it was missing. Can be run again:
 * a second run picks up what changed there and never loosens a status here.
 */
export async function importFromAudienceful(options: { apiKey: string; dryRun: boolean; fetchImpl?: typeof fetch }): Promise<ImportReport> {
  const { apiKey, dryRun } = options;
  const people = (await fetchAudiencefulContacts(apiKey, options.fetchImpl)).filter((p) => p.email && normalizeEmail(p.email));
  const count = (into: Record<string, number>, key: string) => (into[key] = (into[key] ?? 0) + 1);

  const byStatus: Record<string, number> = {};
  const tags: Record<string, number> = {};
  const fields = new Set<string>();
  for (const person of people) {
    count(byStatus, person.status ?? 'none');
    for (const tag of person.tags ?? []) count(tags, typeof tag === 'string' ? tag : tag.name);
    for (const field of Object.keys(person.extra_data ?? {})) fields.add(field);
  }

  // Read once and written in a few big statements, under one lock: somebody signing up meanwhile
  // waits a moment. One person at a time outlasted the 20 seconds the web gives a request.
  const { added, updated } = await db.transaction(async (tx) => {
    if (!dryRun) await tx.execute(sql`LOCK TABLE ${EmailContacts} IN SHARE ROW EXCLUSIVE MODE`);
    const before = new Map((await tx.select().from(EmailContacts)).map((row) => [row.email, row]));
    const after = new Map<string, Contact>();
    for (const person of people) {
      const email = normalizeEmail(person.email);
      after.set(email, importedContact(person, after.get(email) ?? before.get(email), new Date()));
    }
    const rows = [...after.values()];
    if (!dryRun) {
      const columns = Object.keys(getTableColumns(EmailContacts)).filter((name) => name !== 'id');
      const set = Object.fromEntries(columns.map((name) => [name, sql.raw(`excluded."${name}"`)]));
      for (let i = 0; i < rows.length; i += 250) {
        await tx.insert(EmailContacts).values(rows.slice(i, i + 250)).onConflictDoUpdate({ target: EmailContacts.id, set });
      }
    }
    const updated = rows.filter((row) => before.has(row.email)).length;
    return { added: rows.length - updated, updated };
  });

  // Every account, matched to its row by address, or added when Audienceful never had it.
  const known = new Set(people.map((p) => normalizeEmail(p.email)));
  const members = await db
    .select({ userId: UserMetadata.userId, email: UserMetadata.email, firstName: UserMetadata.firstName, lastName: UserMetadata.lastName })
    .from(UserMetadata)
    .where(and(isNotNull(UserMetadata.email), ne(UserMetadata.email, '')));
  const linked = new Set((await db.select({ userId: EmailContacts.userId }).from(EmailContacts)).map((row) => row.userId));
  let membersAdded = 0;
  for (const member of members) {
    // Already kept current by sign-in, which knows their main address better than the cached copy.
    if (linked.has(member.userId)) continue;
    if (!known.has(normalizeEmail(member.email!))) membersAdded++;
    if (!dryRun) await personJoinedOrChanged({ ...member, email: member.email! });
  }

  const list: Record<string, number> = {};
  for (const row of await db.select({ status: EmailContacts.status }).from(EmailContacts)) count(list, row.status);
  return { dryRun, audienceful: { people: people.length, byStatus, tags, fields: [...fields].sort() }, added, updated, membersAdded, list };
}
