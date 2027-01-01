import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../db', () => ({}));
import { allClerkPeople, type ClerkPerson } from '../clerk-people';
import { daysUntil, moveNotice, planNotice } from '../move-notice';

const person = (id: string, email: string, status = 'verified'): ClerkPerson => ({
  id, first_name: 'Ruth', primary_email_address_id: 'e', email_addresses: [{ id: 'e', email_address: email, verification: { status } }],
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('telling members that sign-in moves', () => {
  it('gives both dates, and says nothing has to be done', () => {
    const { subject, text, html } = moveNotice('members', '2027-03-01', 'Ruth');
    expect(subject).toBe('How you sign in to Harvous is changing on March 1, 2027');
    expect(text).toContain('Hi Ruth,');
    expect(text).toContain('On March 31, 2027, we delete Clerk’s copy');
    expect(text).toContain('You don’t need to do anything.');
    expect(html).toContain('<a href="https://harvous.com/privacy/">');
  });

  it('keeps news about Harvous 4 out, which would make it marketing', () => {
    for (const kind of ['members', 'parents'] as const) expect(moveNotice(kind, '2027-03-01').text).not.toMatch(/Harvous 4|notebooks and|unsubscribe/i);
  });

  it('escapes a name, and refuses a day that doesn’t exist', () => {
    expect(moveNotice('parents', '2027-03-01', '<b>').html).toContain('Hi &lt;b&gt;,');
    expect(() => moveNotice('members', '2027-02-30')).toThrow(/Not a date/);
    expect(daysUntil('2027-03-01', Date.parse('2027-01-30T12:00:00Z'))).toBe(30);
  });

  it('sets aside the people it can’t reach', () => {
    const people = [person('a', 'A@x.com'), person('b', 'b@x.com', 'unverified'), person('c', 'c@x.com')];
    expect(planNotice(people, new Set(['c@x.com']))).toEqual({ send: [{ email: 'a@x.com', firstName: 'Ruth' }], unconfirmed: ['b'], bounced: ['c'] });
    expect(planNotice(people, new Set(), new Set(['c'])).send.map((r) => r.email)).toEqual(['c@x.com']);
  });

  it('reads every page, and fails rather than miss people', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'sk');
    const all = [person('a', 'a@x.com'), person('b', 'b@x.com'), person('c', 'c@x.com')];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return Response.json(all.slice(offset, offset + 2));
    }));
    expect((await allClerkPeople(2)).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    vi.stubEnv('CLERK_SECRET_KEY', '');
    await expect(allClerkPeople()).rejects.toThrow();
  });
});
