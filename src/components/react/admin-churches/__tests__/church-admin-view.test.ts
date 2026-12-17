import { describe, expect, it } from 'vitest';
import {
  churchHistory,
  churchStage,
  matchesQuery,
  needsYouItems,
  pilotDaysLeft,
  planLabel,
  staffMailto,
} from '../church-admin-view';
import type { AdminChurch, AdminChurchApplication } from '@/hooks/queries/useAdminChurches';

const NOW = Date.parse('2026-12-14T12:00:00Z');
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
    pilotUntil: day(47),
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
      lastPostAt: day(-126),
    },
    attention: ['quiet'],
    needsYou: ['quiet'],
    ...over,
  };
}

function request(over: Partial<AdminChurchApplication> = {}): AdminChurchApplication {
  return {
    id: 'capp_1',
    hmcChurchId: null,
    name: 'Overcomers Church International',
    city: 'Perryville',
    state: 'MO',
    country: 'US',
    applicantUserId: null,
    applicantRole: 'Church staff',
    contactEmail: 'pastor@example.org',
    timezone: null,
    notes: null,
    status: 'pending',
    createdAt: day(-32),
    interestCount: 0,
    ...over,
  };
}

describe('plan and stage', () => {
  it('counts pilot days and names the plan', () => {
    expect(pilotDaysLeft(church(), NOW)).toBe(47);
    expect(planLabel(church(), NOW)).toBe('Pilot · 47 days left');
    expect(churchStage(church(), NOW)).toBe('pilot');
  });

  it('puts paid first, and an ended pilot or inactive church in ended', () => {
    expect(churchStage(church({ billingPlan: 'church' }), NOW)).toBe('paid');
    expect(planLabel(church({ billingPlan: 'church', billingStatus: 'manual' }), NOW)).toBe('Paid · invoice');
    expect(churchStage(church({ pilotUntil: day(-1) }), NOW)).toBe('ended');
    expect(churchStage(church({ isActive: false }), NOW)).toBe('ended');
    expect(planLabel(church({ isActive: false }), NOW)).toBe('Inactive');
  });
});

describe('needsYouItems', () => {
  it('lists requests and churches oldest first, and the missing checkout last', () => {
    const items = needsYouItems({
      applications: [request(), request({ id: 'capp_2', name: 'Life.Church', createdAt: day(-45) })],
      churches: [church()],
      billingReady: false,
      now: NOW,
    });
    expect(items.map((i) => i.key)).toEqual(['c:chur_1', 'r:capp_2', 'r:capp_1', 'billing']);
  });

  it('leaves out a church a recent note covered, an inactive church, and billing once ready', () => {
    const items = needsYouItems({
      applications: [],
      churches: [church({ needsYou: [] }), church({ id: 'chur_2', isActive: false })],
      billingReady: true,
      now: NOW,
    });
    expect(items).toEqual([]);
  });
});

describe('search', () => {
  it('matches every word, in any field, ignoring case', () => {
    expect(matchesQuery('new hope', 'New Hope Assembly', 'Urbandale')).toBe(true);
    expect(matchesQuery('hope urbandale', 'New Hope Assembly', 'Urbandale')).toBe(true);
    expect(matchesQuery('hope austin', 'New Hope Assembly', 'Urbandale')).toBe(false);
    expect(matchesQuery('  ', 'anything')).toBe(true);
  });
});

describe('churchHistory', () => {
  it('puts the pilot end on top and the rest newest first', () => {
    const events = churchHistory({
      church: church(),
      applications: [request({ createdAt: day(-210), applicantName: 'Pat' })],
      notes: [{ id: 'n1', churchId: 'chur_1', body: 'Called about Christmas Eve', createdByUserId: 'u', createdAt: day(-2) }],
      invoices: [
        {
          id: 'i1',
          churchId: 'chur_1',
          amountCents: 48000,
          reference: 'INV-1',
          sentAt: day(-10),
          paidAt: day(-5),
          coversUntil: null,
          createdAt: day(-10),
        },
      ],
      now: NOW,
    });
    expect(events.map((e) => e.text)).toEqual([
      'Pilot ends',
      'Called about Christmas Eve',
      'Invoice paid: $480 (INV-1)',
      'Invoice sent: $480 (INV-1)',
      'Last post in a channel',
      'Registered on Harvous',
      'Asked to join (Pat, Church staff)',
    ]);
    expect(events[0].future).toBe(true);
  });
});

describe('staffMailto', () => {
  it('writes to everyone with an email, once each', () => {
    expect(staffMailto('New Hope', ['a@x.org', null, 'a@x.org', 'b@x.org'])).toBe(
      'mailto:a%40x.org,b%40x.org?subject=New%20Hope%20on%20Harvous',
    );
    expect(staffMailto('New Hope', [null])).toBeNull();
  });
});
