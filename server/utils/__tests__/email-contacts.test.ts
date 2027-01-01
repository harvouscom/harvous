/** The email list never turns a stop back into a yes, whoever is writing to it. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db', () => ({ db: {} }));

const { contactsToCsv, fetchAudiencefulContacts, importedContact, memberContact, newsletterContact, statusFromAudienceful, withTag, withoutTag } = await import('../email-contacts');

const now = new Date('2027-01-02T12:00:00Z');
const before = new Date('2026-06-01T12:00:00Z');
type Contact = ReturnType<typeof memberContact>;
const row = (over: Partial<Contact> = {}): Contact => ({
  id: 'c1', email: 'maya@example.com', userId: 'user_1', firstName: 'Maya', lastName: null, status: 'subscribed', statusChangedAt: before,
  emailVerified: true, source: 'signup', signupAttribution: null, tags: [], audienceful: null, createdAt: before, updatedAt: before, ...over,
});
const maya = { userId: 'user_1', email: ' Maya@Example.com ' };

describe('memberContact', () => {
  it('adds a new member, with a tidy address', () => {
    expect(memberContact({ ...maya, emailVerified: true, signupAttribution: { from: 'share' } }, undefined, undefined, now)).toMatchObject({
      email: 'maya@example.com', userId: 'user_1', status: 'subscribed', source: 'signup', signupAttribution: { from: 'share' },
    });
  });

  it('links somebody who only got the emails, keeping their tags and what Audienceful held', () => {
    const there = row({ userId: null, source: 'audienceful', tags: ['Beta'], audienceful: { country: 'US' } });
    expect(memberContact(maya, undefined, there, now)).toMatchObject({ id: 'c1', userId: 'user_1', source: 'audienceful', tags: ['Beta'], audienceful: { country: 'US' } });
  });

  it('keeps an unsubscribe through a sign-up, a name change and a new address', () => {
    const stopped = row({ status: 'unsubscribed' });
    expect(memberContact({ ...maya, emailVerified: true }, undefined, { ...stopped, userId: null }, now).status).toBe('unsubscribed');
    expect(memberContact({ ...maya, firstName: 'M' }, stopped, stopped, now)).toMatchObject({ status: 'unsubscribed', statusChangedAt: before });
    expect(memberContact({ ...maya, email: 'new@example.com' }, stopped, undefined, now)).toMatchObject({ id: 'c1', email: 'new@example.com', status: 'unsubscribed' });
    expect(memberContact({ ...maya, email: 'new@example.com' }, stopped, row({ id: 'c2', userId: null, email: 'new@example.com' }), now)).toMatchObject({ id: 'c2', status: 'unsubscribed' });
  });

  it('forgets a bounce only when the address changes', () => {
    const bounced = row({ status: 'bounced' });
    expect(memberContact(maya, bounced, bounced, now).status).toBe('bounced');
    expect(memberContact({ ...maya, email: 'new@example.com' }, bounced, undefined, now).status).toBe('subscribed');
  });

  it('does not carry a proven address over to a new, unproven one', () => {
    expect(memberContact({ ...maya, email: 'new@example.com' }, row(), undefined, now).emailVerified).toBeNull();
  });
});

describe('importedContact', () => {
  const from = { email: 'Maya@example.com', status: 'active', tags: ['User', { name: 'Beta' }], extra_data: { first_name: 'Maya', church: 'Grace' }, created_at: '2025-03-01T00:00:00Z', open_rate: 0.5 };

  it('keeps tags, dates and every detail', () => {
    expect(importedContact(from, undefined, now)).toMatchObject({
      email: 'maya@example.com', userId: null, firstName: 'Maya', status: 'subscribed', source: 'audienceful',
      tags: ['User', 'Beta'], audienceful: from, createdAt: new Date('2025-03-01T00:00:00Z'),
    });
  });

  it('brings an unsubscribe over, and never undoes one on a second run', () => {
    expect(importedContact({ ...from, status: 'unsubscribed' }, row(), now).status).toBe('unsubscribed');
    expect(importedContact(from, row({ status: 'unsubscribed', tags: ['user'] }), now)).toMatchObject({ status: 'unsubscribed', userId: 'user_1', tags: ['user', 'Beta'] });
  });

  it('leaves somebody on who asked for the emails again, until Audienceful says something new', () => {
    const again = newsletterContact('maya@example.com', '/blog/', row({ status: 'unsubscribed', audienceful: { status: 'unsubscribed' } }), now);
    expect(again).toMatchObject({ status: 'subscribed', statusChangedAt: now, tags: ['Newsletter'], userId: 'user_1' });
    expect(importedContact({ email: 'maya@example.com', status: 'unsubscribed' }, again, now).status).toBe('subscribed');
    expect(importedContact({ email: 'maya@example.com', status: 'bounced' }, again, now).status).toBe('bounced');
    expect(importedContact({ email: 'maya@example.com', status: 'unsubscribed' }, row({ audienceful: { status: 'active' } }), now).status).toBe('unsubscribed');
  });

  it('never reads an unknown status as a yes', () => {
    expect(['cleaned', 'not_subscribed', 'something new', undefined].map(statusFromAudienceful)).toEqual(['bounced', 'unsubscribed', 'unconfirmed', 'unconfirmed']);
  });
});

describe('fetchAudiencefulContacts', () => {
  it('follows every page, and refuses half a list', async () => {
    const pages = [{ data: [{ email: 'a@x.co' }], has_more: true, next_cursor: 'n' }, { data: [{ email: 'b@x.co' }], has_more: false, next_cursor: null }];
    const fetchImpl = vi.fn(async () => Response.json(pages.shift()));
    expect(await fetchAudiencefulContacts('k', fetchImpl as unknown as typeof fetch)).toHaveLength(2);
    await expect(fetchAudiencefulContacts('k', (async () => Response.json({ data: [], has_more: true })) as unknown as typeof fetch)).rejects.toThrow('more');
  });
});

describe('tags', () => {
  it('adds and removes whatever the capitals', () => {
    expect(withTag(['Beta'], ' beta ')).toEqual(['Beta']);
    expect(withTag(['Beta'], 'Church leader')).toEqual(['Beta', 'Church leader']);
    expect(withoutTag(['Beta', 'User'], 'BETA')).toEqual(['User']);
  });
});

describe('contactsToCsv', () => {
  it('quotes what needs it, and never hands a spreadsheet a formula', () => {
    const [head, line] = contactsToCsv([row({ firstName: '=HYPERLINK("x")', lastName: 'Ellis, M', tags: ['A', 'B'], audienceful: { notes: 'Met "in" May' } })]).split('\r\n');
    expect(head.split(',')).toHaveLength(10);
    expect(line).toContain(`"'=HYPERLINK(""x"")","Ellis, M",subscribed,`);
    expect(line).toContain(',yes,A; B,');
    expect(line).toContain('"{""notes"":""Met \\""in\\"" May""}"');
  });
});
