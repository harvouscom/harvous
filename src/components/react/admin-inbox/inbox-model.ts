/**
 * The admin inbox (Derek, 2026-12-17, canvas "How the church admin should work", page "The whole
 * admin": B, one inbox and a Go to bar). Everything across the admin that is waiting on a person,
 * as one list, oldest first, and what Go to can jump to. Pure, so it is tested without React.
 */
import type { AdminChurch, AdminChurchApplication, AdminChurchAttention } from '@/hooks/queries/useAdminChurches';
import type { SupportTicketListItem } from '@/hooks/queries/useAdminSupport';
import type { AdminFamilyListItem } from '@/hooks/queries/useAdminFamilies';
import type { DiagnosticIssueSummary } from '@/hooks/queries/useAdminDiagnostics';
import {
  ATTENTION_LABEL,
  churchLocation,
  daysAgo,
  matchesQuery,
  needsYouItems,
  requestWhyLine,
} from '../admin-churches/church-admin-view';

/** The slice of a Discover submission the inbox reads; the review card gets the whole row. */
export type InboxSubmission = {
  id: string;
  title: string;
  kind: string;
  authorDisplayName: string | null;
  createdAt: string | Date;
  staffReadAt: string | Date | null;
};

/** A family that escalated to Harvous is somebody asking for help, so it waits under Support. */
export type InboxFilter = 'all' | 'churches' | 'support' | 'content' | 'system';

export const INBOX_FILTERS: Array<{ key: InboxFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'churches', label: 'Churches' },
  { key: 'support', label: 'Support' },
  { key: 'content', label: 'Content' },
  { key: 'system', label: 'System' },
];

type Base = { key: string; since: string; title: string; why: string; label: string };

export type InboxItem =
  | (Base & { kind: 'request'; filter: 'churches'; application: AdminChurchApplication })
  | (Base & { kind: 'church'; filter: 'churches'; church: AdminChurch; reasons: AdminChurchAttention[] })
  | (Base & { kind: 'billing'; filter: 'churches'; pilotCount: number })
  | (Base & { kind: 'support'; filter: 'support'; ticket: SupportTicketListItem })
  | (Base & { kind: 'discover'; filter: 'content'; submissionId: string })
  | (Base & { kind: 'family'; filter: 'support'; family: AdminFamilyListItem })
  | (Base & { kind: 'problem'; filter: 'system'; issue: DiagnosticIssueSummary });

const iso = (at: string | Date) => (typeof at === 'string' ? at : at.toISOString());

export function ticketTitle(ticket: Pick<SupportTicketListItem, 'message' | 'ticketNumber'>): string {
  const firstLine = ticket.message.split('\n').find((line) => line.trim()) ?? '';
  const text = firstLine.trim();
  if (text) return text.length > 90 ? `${text.slice(0, 89).trimEnd()}…` : text;
  return ticket.ticketNumber ? `Ticket #${ticket.ticketNumber}` : 'Support ticket';
}

/**
 * Open support tickets, Discover submissions waiting for review, families a member escalated, open
 * problems (dated by when they were last seen), and
 * the Churches page's own "Needs you" (requests, churches to check on, billing), oldest first.
 * Billing has no date of its own, so it stays at the end, as it does on the Churches page.
 */
export function buildInbox(input: {
  applications: AdminChurchApplication[];
  churches: AdminChurch[];
  billingReady: boolean;
  tickets: SupportTicketListItem[];
  submissions: InboxSubmission[];
  families: AdminFamilyListItem[];
  /** Errors people ran into, from System. Only open ones wait here. */
  problems?: DiagnosticIssueSummary[];
  now?: number;
}): InboxItem[] {
  const now = input.now ?? Date.now();
  const dated: InboxItem[] = [];
  let billing: InboxItem | null = null;

  for (const item of needsYouItems({
    applications: input.applications,
    churches: input.churches,
    billingReady: input.billingReady,
    now,
  })) {
    if (item.kind === 'request') {
      const row = item.application;
      dated.push({
        kind: 'request',
        filter: 'churches',
        key: item.key,
        since: item.since,
        label: 'Request',
        title: row.name,
        why: requestWhyLine(row, now),
        application: row,
      });
    } else if (item.kind === 'church') {
      const { church, reasons } = item;
      const planReason = reasons.includes('lapsed') || reasons.includes('pilot_ending');
      dated.push({
        kind: 'church',
        filter: 'churches',
        key: item.key,
        since: item.since,
        label: planReason ? 'Plan' : 'Check in',
        title: church.name,
        why: [
          reasons.map((r) => ATTENTION_LABEL[r]).join(', '),
          church.health?.lastPostAt ? `last post ${daysAgo(church.health.lastPostAt, now)}` : null,
          churchLocation(church) || null,
        ]
          .filter(Boolean)
          .join(' · '),
        church,
        reasons,
      });
    } else {
      billing = {
        kind: 'billing',
        filter: 'churches',
        key: item.key,
        since: item.since,
        label: 'Billing',
        title: 'Church plan checkout',
        why: `Polar has no church products yet; ${
          item.pilotCount === 1 ? '1 church is' : `${item.pilotCount} churches are`
        } in a pilot`,
        pilotCount: item.pilotCount,
      };
    }
  }

  for (const ticket of input.tickets) {
    if (ticket.status !== 'open') continue;
    dated.push({
      kind: 'support',
      filter: 'support',
      key: `t:${ticket.id}`,
      since: ticket.createdAt,
      label: 'Support',
      title: ticketTitle(ticket),
      why: [
        ticket.userName || ticket.userEmail || 'Someone',
        ticket.topic || null,
        ticket.ticketNumber ? `#${ticket.ticketNumber}` : null,
        ticket.unread ? 'unread' : null,
      ]
        .filter(Boolean)
        .join(' · '),
      ticket,
    });
  }

  for (const row of input.submissions) {
    dated.push({
      kind: 'discover',
      filter: 'content',
      key: `d:${row.id}`,
      since: iso(row.createdAt),
      label: 'Discover',
      title: row.title,
      why: [
        `Shared by ${row.authorDisplayName ?? 'a Harvous user'}`,
        row.kind,
        row.staffReadAt ? 'opened before' : null,
      ]
        .filter(Boolean)
        .join(' · '),
      submissionId: row.id,
    });
  }

  for (const family of input.families) {
    if (!family.escalated) continue;
    dated.push({
      kind: 'family',
      filter: 'support',
      key: `f:${family.id}`,
      since: family.createdAt,
      label: 'Family',
      title: family.name,
      why: [
        'Escalated',
        `${family.members} ${family.members === 1 ? 'member' : 'members'}`,
        family.pendingRequests ? `${family.pendingRequests} waiting` : null,
        family.frozen ? 'frozen' : null,
      ]
        .filter(Boolean)
        .join(' · '),
      family,
    });
  }

  for (const issue of input.problems ?? []) {
    if (issue.status !== 'open') continue;
    dated.push({
      kind: 'problem',
      filter: 'system',
      key: `p:${issue.issueSignature}`,
      since: issue.lastSeen,
      label: 'Problem',
      title: issue.message.trim().split('\n')[0] || 'Unnamed problem',
      why: [`Seen ${issue.count === 1 ? 'once' : `${issue.count} times`}`, issue.topRoute].filter(Boolean).join(' · '),
      issue,
    });
  }

  dated.sort((a, b) => new Date(a.since).getTime() - new Date(b.since).getTime());
  return billing ? [...dated, billing] : dated;
}

export function inboxCounts(items: InboxItem[]): Record<InboxFilter, number> {
  const counts: Record<InboxFilter, number> = { all: items.length, churches: 0, support: 0, content: 0, system: 0 };
  for (const item of items) counts[item.filter] += 1;
  return counts;
}

/** "48d", "today": how long an item has waited, for the narrow column on the right. */
export function waitedShort(since: string, now = Date.now()): string {
  const days = Math.floor((now - new Date(since).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return '';
  return days <= 0 ? 'today' : `${days}d`;
}

// ─── Go to ───────────────────────────────────────────────────────────────────

export type GoToSection = { key: string; label: string; to: string; words?: string };

export type GoToResult = {
  key: string;
  group: 'Pages' | 'Churches' | 'Requests' | 'Support' | 'Families';
  label: string;
  detail?: string;
  to: string;
  /** The inbox item to open there. */
  item?: string;
};

/**
 * What Go to offers for `q`: pages first, then churches, requests, open tickets and families whose
 * name, place or person matches every word. An empty query lists the pages alone. Families are
 * the server's own search results for the query.
 */
export function goToResults(
  q: string,
  sources: {
    sections: GoToSection[];
    churches: AdminChurch[];
    applications: AdminChurchApplication[];
    tickets: SupportTicketListItem[];
    families: AdminFamilyListItem[];
    churchTo: (churchId: string) => string;
    /** Requests and tickets open as items in the inbox. */
    inboxTo: string;
    familyTo: (familyId: string) => string;
  },
  limitPerGroup = 6,
): GoToResult[] {
  const query = q.trim();
  const pages = sources.sections
    .filter((s) => matchesQuery(query, s.label, s.words))
    .map((s) => ({ key: `p:${s.key}`, group: 'Pages' as const, label: s.label, to: s.to }));
  if (!query) return pages;

  const churches = sources.churches
    .filter((c) => matchesQuery(query, c.name, c.city, c.state, c.country))
    .slice(0, limitPerGroup)
    .map((c) => ({
      key: `c:${c.id}`,
      group: 'Churches' as const,
      label: c.name,
      detail: churchLocation(c) || undefined,
      to: sources.churchTo(c.id),
    }));
  const requests = sources.applications
    .filter((r) => matchesQuery(query, r.name, r.city, r.state, r.applicantName, r.contactEmail))
    .slice(0, limitPerGroup)
    .map((r) => ({
      key: `r:${r.id}`,
      group: 'Requests' as const,
      label: r.name,
      detail: [churchLocation(r), r.applicantName].filter(Boolean).join(' · ') || undefined,
      to: sources.inboxTo,
      item: `r:${r.id}`,
    }));
  const tickets = sources.tickets
    .filter((t) =>
      matchesQuery(query, t.message, t.userName, t.userEmail, t.ticketNumber ? `#${t.ticketNumber} ${t.ticketNumber}` : null),
    )
    .slice(0, limitPerGroup)
    .map((t) => ({
      key: `t:${t.id}`,
      group: 'Support' as const,
      label: ticketTitle(t),
      detail: [t.userName || t.userEmail, t.status === 'closed' ? 'closed' : null].filter(Boolean).join(' · ') || undefined,
      to: sources.inboxTo,
      item: `t:${t.id}`,
    }));
  // The server already searched these (by member email, user id or family id), so they are
  // taken as found rather than matched again on a name the query may not contain.
  const families = sources.families
    .slice(0, limitPerGroup)
    .map((f) => ({
      key: `f:${f.id}`,
      group: 'Families' as const,
      label: f.name,
      detail: `${f.members} ${f.members === 1 ? 'member' : 'members'}`,
      to: sources.familyTo(f.id),
    }));
  return [...pages, ...churches, ...requests, ...tickets, ...families];
}

/**
 * What is open beside the list. The address may name an item that is gone: one that was here a
 * moment ago was just handled, so the next one takes its place; one that never was (an old link)
 * is reported as `missing`, so the page can say so instead of showing something else.
 */
export function openItem(
  shown: InboxItem[],
  wanted: string | null,
  opts: { narrow: boolean; seen: ReadonlyMap<string, number> },
): { item: InboxItem | null; missing: boolean } {
  const first = opts.narrow ? null : (shown[0] ?? null);
  if (!wanted) return { item: first, missing: false };
  const found = shown.find((item) => item.key === wanted);
  if (found) return { item: found, missing: false };
  const was = opts.seen.get(wanted);
  if (was === undefined) return { item: null, missing: true };
  return { item: opts.narrow ? null : (shown[Math.min(was, shown.length - 1)] ?? null), missing: false };
}
