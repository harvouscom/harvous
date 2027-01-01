/**
 * Pure helpers for /admin/churches: the words on a row, which stage a church is in, what goes on
 * "Needs you", and one church's history. No React, no fetching, so they are tested on their own
 * (__tests__/church-admin-view.test.ts).
 */
import type {
  AdminChurch,
  AdminChurchApplication,
  AdminChurchAttention,
  AdminChurchInvoice,
  AdminChurchNote,
  AdminHmcInterestRow,
} from '@/hooks/queries/useAdminChurches';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The words a concierge reads on a row; neutral chips, never a coloured dot. */
export const ATTENTION_LABEL: Record<AdminChurchAttention, string> = {
  lapsed: 'Plan ended',
  pilot_ending: 'Pilot ending',
  never_posted: 'Never posted',
  quiet: 'Quiet 2+ weeks',
  no_service_times: 'No service times',
  no_one_connected: 'No one connected',
};

type PlanFields = Pick<AdminChurch, 'isActive' | 'billingPlan' | 'pilotUntil'> & { billingStatus?: string | null };

/** Whole days left in a pilot (rounded up), or null when there is no live pilot. Mirrors churchSponsorship(). */
export function pilotDaysLeft(church: PlanFields, now = Date.now()): number | null {
  if (church.billingPlan || !church.pilotUntil) return null;
  const end = new Date(church.pilotUntil).getTime();
  if (Number.isNaN(end) || end <= now) return null;
  return Math.ceil((end - now) / DAY_MS);
}

export type ChurchStage = 'pilot' | 'paid' | 'ended';

/** Where an active-or-not church sits in the pipeline. Paid wins, then a live pilot. */
export function churchStage(church: PlanFields, now = Date.now()): ChurchStage {
  if (!church.isActive) return 'ended';
  if (church.billingPlan) return 'paid';
  return pilotDaysLeft(church, now) !== null ? 'pilot' : 'ended';
}

export function formatDay(iso: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = {}): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...opts });
}

/** "today", "yesterday", "12 days ago". */
export function daysAgo(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const days = Math.floor((now - new Date(iso).getTime()) / DAY_MS);
  if (Number.isNaN(days)) return null;
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** The plan in a few words: "Pilot · 47 days left", "Paid · invoice", "Plan ended", "Inactive". */
export function planLabel(church: PlanFields, now = Date.now()): string {
  if (!church.isActive) return 'Inactive';
  if (church.billingPlan) return church.billingStatus === 'manual' ? 'Paid · invoice' : 'Paid · Polar';
  const left = pilotDaysLeft(church, now);
  if (left !== null) return `Pilot · ${left} ${left === 1 ? 'day' : 'days'} left`;
  return 'Plan ended';
}

export function churchLocation(church: Pick<AdminChurch, 'city' | 'state' | 'country'>): string {
  return [church.city, church.state].filter(Boolean).join(', ');
}

/** One line: reach, then activity. The plan is a chip of its own. */
export function healthLine(church: AdminChurch, now = Date.now()): string {
  const h = church.health;
  if (!h) return churchLocation(church);
  const lastPost = h.lastPostAt ? `last post ${daysAgo(h.lastPostAt, now)}` : 'never posted';
  return [
    `${h.connectedCount} connected`,
    `${h.channelCount} ${h.channelCount === 1 ? 'channel' : 'channels'}`,
    lastPost,
    churchLocation(church) || null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: cents % 100 ? 2 : 0 });
}

// ─── Needs you ───────────────────────────────────────────────────────────────

export type NeedsYouItem =
  | { kind: 'request'; key: string; since: string; application: AdminChurchApplication }
  | { kind: 'church'; key: string; since: string; church: AdminChurch; reasons: AdminChurchAttention[] }
  | { kind: 'billing'; key: string; since: string; pilotCount: number };

/**
 * Everything waiting on a Harvous admin, oldest first: requests to answer, churches whose
 * "Needs you" reasons are not covered by a recent note, and a missing checkout while any church
 * is on a pilot (it will have nothing to pay with when the pilot ends).
 */
export function needsYouItems(input: {
  applications: AdminChurchApplication[];
  churches: AdminChurch[];
  billingReady: boolean;
  now?: number;
}): NeedsYouItem[] {
  const now = input.now ?? Date.now();
  const items: NeedsYouItem[] = [];
  for (const application of input.applications) {
    items.push({ kind: 'request', key: `r:${application.id}`, since: application.createdAt, application });
  }
  for (const church of input.churches) {
    if (!church.isActive) continue;
    const reasons = church.needsYou ?? church.attention ?? [];
    if (reasons.length === 0) continue;
    // A church has been waiting since it last posted, or since it was registered.
    const since = church.health?.lastPostAt ?? church.createdAt;
    items.push({ kind: 'church', key: `c:${church.id}`, since, church, reasons });
  }
  items.sort((a, b) => new Date(a.since).getTime() - new Date(b.since).getTime());
  const pilotCount = input.churches.filter((c) => churchStage(c, now) === 'pilot').length;
  if (!input.billingReady && pilotCount > 0) {
    items.push({ kind: 'billing', key: 'billing', since: new Date(now).toISOString(), pilotCount });
  }
  return items;
}

/** Why a church's request is waiting, in one line: how long, who, and whether they can be approved. */
export function requestWhyLine(row: AdminChurchApplication, now = Date.now()): string {
  const waited = Math.max(0, Math.floor((now - new Date(row.createdAt).getTime()) / DAY_MS));
  return [
    `Waiting ${waited} ${waited === 1 ? 'day' : 'days'}`,
    [row.applicantName, row.applicantRole].filter(Boolean).join(', ') || null,
    row.applicantUserId ? 'has an account' : 'no Harvous account yet',
    row.hmcChurchId ? 'in Here’s My Church' : 'not in the directory',
    row.interestCount ? `${row.interestCount} already picked it` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

// ─── Search ──────────────────────────────────────────────────────────────────

const norm = (value: string | null | undefined) => (value ?? '').toLowerCase();

/** Case-insensitive match on any of the words in `q` against name, place and contact. */
export function matchesQuery(q: string, ...fields: Array<string | null | undefined>): boolean {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fields.map(norm).join(' ');
  return words.every((word) => hay.includes(word));
}

export function leadMatches(q: string, row: AdminHmcInterestRow): boolean {
  return matchesQuery(q, row.churchName, row.churchCity, row.churchState);
}

export function applicationMatches(q: string, row: AdminChurchApplication): boolean {
  return matchesQuery(q, row.name, row.city, row.state, row.applicantName, row.contactEmail);
}

export function churchMatches(q: string, row: AdminChurch): boolean {
  return matchesQuery(q, row.name, row.city, row.state, row.country);
}

// ─── One church's history ────────────────────────────────────────────────────

export type HistoryEvent = { key: string; at: string; text: string; future?: boolean; note?: boolean };

/**
 * What has happened at a church, newest first, with anything still ahead (the pilot's end) on
 * top. Built from what is already stored: the request, registration, invoices, notes, the last post.
 */
export function churchHistory(input: {
  church: Pick<AdminChurch, 'createdAt' | 'pilotUntil' | 'billingPlan'> & { health?: AdminChurch['health'] };
  applications: AdminChurchApplication[];
  notes: AdminChurchNote[];
  invoices: AdminChurchInvoice[];
  now?: number;
}): HistoryEvent[] {
  const now = input.now ?? Date.now();
  const events: HistoryEvent[] = [];
  const { church } = input;
  if (church.pilotUntil && !church.billingPlan) {
    const end = new Date(church.pilotUntil).getTime();
    events.push({
      key: 'pilot-end',
      at: church.pilotUntil,
      text: end > now ? 'Pilot ends' : 'Pilot ended',
      future: end > now,
    });
  }
  events.push({ key: 'registered', at: church.createdAt, text: 'Registered on Harvous' });
  for (const app of input.applications) {
    events.push({
      key: `app-${app.id}`,
      at: app.createdAt,
      text: `Asked to join${app.applicantName ? ` (${app.applicantName}${app.applicantRole ? `, ${app.applicantRole}` : ''})` : ''}`,
    });
  }
  if (church.health?.lastPostAt) {
    events.push({ key: 'last-post', at: church.health.lastPostAt, text: 'Last post in a channel' });
  }
  for (const invoice of input.invoices) {
    const what = `${formatMoney(invoice.amountCents)}${invoice.reference ? ` (${invoice.reference})` : ''}`;
    events.push({ key: `inv-sent-${invoice.id}`, at: invoice.sentAt, text: `Invoice sent: ${what}` });
    if (invoice.paidAt) events.push({ key: `inv-paid-${invoice.id}`, at: invoice.paidAt, text: `Invoice paid: ${what}` });
  }
  for (const note of input.notes) {
    events.push({ key: `note-${note.id}`, at: note.createdAt, text: note.body, note: true });
  }
  return events
    .filter((e) => !Number.isNaN(new Date(e.at).getTime()))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

/** A mailto for everyone on a church's staff that has an email. Null when nobody does. */
export function staffMailto(churchName: string, emails: Array<string | null | undefined>): string | null {
  const to = [...new Set(emails.filter((e): e is string => Boolean(e && e.includes('@'))))];
  if (to.length === 0) return null;
  return `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(`${churchName} on Harvous`)}`;
}

/** A note to someone who asked from harvous.com: sign in with this email and the request is theirs. */
export function setupMailto(
  row: { name: string; contactEmail: string | null; applicantName?: string | null },
  origin: string,
): string {
  const first = (row.applicantName ?? '').trim().split(/\s+/)[0];
  const body = [
    first ? `Hi ${first},` : 'Hi,',
    '',
    `Thanks for asking about bringing ${row.name} to Harvous. The next step is to sign in, or create a free account, with this email address:`,
    '',
    `${origin}/churches/start`,
    '',
    'Your request will already be there, and I will set your church up with you from there.',
    '',
    'Derek',
  ].join('\n');
  return `mailto:${encodeURIComponent(row.contactEmail ?? '')}?subject=${encodeURIComponent(
    `Setting up ${row.name} on Harvous`,
  )}&body=${encodeURIComponent(body)}`;
}
