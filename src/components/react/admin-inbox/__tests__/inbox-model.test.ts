import { describe, expect, it } from 'vitest';
import { buildInbox, goToResults, inboxCounts, openItem, ticketTitle, waitedShort } from '../inbox-model';
import type { AdminChurch, AdminChurchApplication } from '@/hooks/queries/useAdminChurches';
import type { SupportTicketListItem } from '@/hooks/queries/useAdminSupport';
import type { DiagnosticIssueSummary } from '@/hooks/queries/useAdminDiagnostics';
import type { AdminFamilyListItem } from '@/hooks/queries/useAdminFamilies';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString();

function church(over: Partial<AdminChurch> = {}): AdminChurch {
  return {
    id: 'chur_1',
    orgId: 'org_1',
    name: 'New Hope Assembly of God Church',
    city: 'Urbandale',
    state: 'IA',
    country: 'US',
    createdBy: 'user_1',
    billingPlan: null,
    pilotUntil: day(44),
    isActive: true,
    createdAt: day(-200),
    spaceCount: 3,
    health: {
      connectedCount: 2,
      staffCount: 1,
      channelCount: 3,
      serviceTimeCount: 3,
      joinedByLinkCount: 0,
      inReviewCount: 0,
      lastPostAt: day(-129),
    },
    attention: ['quiet'],
    needsYou: ['quiet'],
    ...over,
  };
}

function request(over: Partial<AdminChurchApplication> = {}): AdminChurchApplication {
  return {
    id: 'capp_1',
    hmcChurchId: 'hmc_1',
    name: 'Life.Church',
    city: 'Clive',
    state: 'IA',
    country: 'US',
    applicantUserId: null,
    applicantRole: 'Teacher',
    contactEmail: 'someone@example.org',
    timezone: null,
    notes: null,
    status: 'pending',
    createdAt: day(-48),
    interestCount: 0,
    ...over,
  };
}

function ticket(over: Partial<SupportTicketListItem> = {}): SupportTicketListItem {
  return {
    id: 'fb_1',
    ticketNumber: 6,
    topic: 'Question',
    message: 'Is there a plug-in for Obsidian?\nI keep notes there too.',
    userName: 'Mark R.',
    userEmail: 'mark@example.org',
    status: 'open',
    unread: false,
    repliedAt: null,
    createdAt: day(-40),
    ...over,
  };
}

function family(over: Partial<AdminFamilyListItem> = {}): AdminFamilyListItem {
  return {
    id: 'fam_1',
    name: 'The Parkers',
    ownerUserId: 'user_2',
    members: 3,
    pendingRequests: 1,
    escalated: true,
    frozen: false,
    createdAt: day(-10),
    ...over,
  };
}

function problem(over: Partial<DiagnosticIssueSummary> = {}): DiagnosticIssueSummary {
  return {
    issueSignature: 'sig_1',
    message: 'Autosave failed (conflict 409)',
    count: 1,
    lastSeen: day(-2),
    topRoute: '/note/1',
    sources: ['client_api'],
    status: 'open',
    adminNotes: null,
    ...over,
  };
}

const submission = { id: 'dl_1', title: 'Advent in four weeks', kind: 'template', authorDisplayName: 'Ana', createdAt: day(-5), staffReadAt: null };

describe('buildInbox', () => {
  const items = buildInbox({
    applications: [request()],
    churches: [church()],
    billingReady: false,
    tickets: [ticket(), ticket({ id: 'fb_2', status: 'closed' })],
    submissions: [submission],
    families: [family(), family({ id: 'fam_2', escalated: false })],
    problems: [problem(), problem({ issueSignature: 'sig_2', status: 'resolved' })],
    now: NOW,
  });

  it('puts everything waiting in one list, oldest first, with billing last', () => {
    expect(items.map((i) => i.key)).toEqual(['c:chur_1', 'r:capp_1', 't:fb_1', 'f:fam_1', 'd:dl_1', 'p:sig_1', 'billing']);
  });

  it('leaves out closed tickets, families nobody escalated and fixed problems', () => {
    expect(items.some((i) => i.key === 't:fb_2')).toBe(false);
    expect(items.some((i) => i.key === 'f:fam_2')).toBe(false);
    expect(items.some((i) => i.key === 'p:sig_2')).toBe(false);
  });

  it('counts each filter', () => {
    expect(inboxCounts(items)).toEqual({ all: 7, churches: 3, support: 2, content: 1, system: 1 });
  });

  it('says why each one is waiting', () => {
    const t = items.find((i) => i.key === 't:fb_1');
    expect(t?.title).toBe('Is there a plug-in for Obsidian?');
    expect(t?.why).toBe('Mark R. · Question · #6');
    expect(items.find((i) => i.key === 'c:chur_1')?.label).toBe('Check in');
    expect(items.find((i) => i.key === 'r:capp_1')?.why).toContain('Waiting 48 days');
  });
});

describe('small helpers', () => {
  it('titles a ticket by its first line, cut long', () => {
    expect(ticketTitle({ message: '\n\n  Hello there  ', ticketNumber: 2 })).toBe('Hello there');
    expect(ticketTitle({ message: '', ticketNumber: 9 })).toBe('Ticket #9');
    expect(ticketTitle({ message: 'x'.repeat(120), ticketNumber: null }).length).toBe(90);
  });

  it('says how long something waited', () => {
    expect(waitedShort(day(-48), NOW)).toBe('48d');
    expect(waitedShort(day(0), NOW)).toBe('today');
  });
});

describe('goToResults', () => {
  const sources = {
    sections: [
      { key: 'churches', label: 'Churches', to: '/admin/churches', words: 'pilots' },
      { key: 'usage', label: 'Usage', to: '/admin/usage' },
    ],
    churches: [church()],
    applications: [request()],
    tickets: [ticket()],
    families: [family()],
    churchTo: (id: string) => `/admin/churches/${id}`,
    inboxTo: '/admin',
    familyTo: (id: string) => `/admin/families/${id}`,
  };

  it('lists only pages for an empty query', () => {
    expect(goToResults('', sources).map((r) => r.label)).toEqual(['Churches', 'Usage']);
  });

  it('finds pages by their other words, and churches by place', () => {
    expect(goToResults('pilots', sources).map((r) => r.key)).toEqual(['p:churches', 'f:fam_1']);
    const found = goToResults('urbandale', sources);
    expect(found[0]).toMatchObject({ group: 'Churches', to: '/admin/churches/chur_1' });
  });

  it('finds a ticket by number and a request by its applicant’s email', () => {
    expect(goToResults('#6', sources)).toContainEqual(expect.objectContaining({ to: '/admin', item: 't:fb_1' }));
    expect(goToResults('someone@example', sources)).toContainEqual(expect.objectContaining({ to: '/admin', item: 'r:capp_1' }));
  });
});

describe('openItem', () => {
  const items = buildInbox({
    applications: [request()],
    churches: [],
    billingReady: true,
    tickets: [ticket(), ticket({ id: 'fb_2', createdAt: day(-1) })],
    submissions: [],
    families: [],
    now: NOW,
  });
  const none = new Map<string, number>();
  const wide = { narrow: false, seen: none };

  it('opens the oldest on a computer and the list on a phone', () => {
    expect(openItem(items, null, wide).item?.key).toBe('r:capp_1');
    expect(openItem(items, null, { narrow: true, seen: none }).item).toBeNull();
  });

  it('opens the one the address names', () => {
    expect(openItem(items, 't:fb_2', wide)).toMatchObject({ item: { key: 't:fb_2' }, missing: false });
  });

  it('moves on to the next one when the open one was just handled', () => {
    const seen = new Map([['r:capp_1', 0], ['t:gone', 1], ['t:last', 3]]);
    expect(openItem(items, 't:gone', { narrow: false, seen }).item?.key).toBe('t:fb_1');
    expect(openItem(items, 't:last', { narrow: false, seen }).item?.key).toBe('t:fb_2');
    expect(openItem(items, 't:gone', { narrow: true, seen })).toEqual({ item: null, missing: false });
    expect(openItem([], 't:gone', { narrow: false, seen })).toEqual({ item: null, missing: false });
  });

  it('says so when a link names something that is not waiting', () => {
    expect(openItem(items, 't:old', wide)).toEqual({ item: null, missing: true });
  });
});
