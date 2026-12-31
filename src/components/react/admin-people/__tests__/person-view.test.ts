import { describe, expect, it } from 'vitest';
import { audiencefulDetails, audiencefulTags, formatLastHere, personKind, personName } from '../person-view';

describe('person view', () => {
  it('names and sorts people by what we know', () => {
    expect(personName({ firstName: 'Maya', lastName: null, email: 'm@example.com' })).toBe('Maya');
    expect(personName({ firstName: null, lastName: null, email: 'm@example.com' })).toBe('m@example.com');
    expect(personKind({ userId: null, plus: false, child: false })).toBe('Email only');
    // Covered by a parent's Plus, but being a child is what matters before writing to them.
    expect(personKind({ userId: 'user_1', plus: true, child: true })).toBe('Child member');
  });

  it('says how long ago by the calendar, not by 24 hours', () => {
    const now = new Date(2026, 11, 31, 1, 0);
    expect(formatLastHere(new Date(2026, 11, 30, 23, 0).toISOString(), now)).toBe('Yesterday');
    expect(formatLastHere(new Date(2026, 11, 31, 0, 30).toISOString(), now)).toBe('Today');
    expect(formatLastHere(null, now)).toBe('—');
  });

  it('shows every detail Audienceful held that has a value', () => {
    const from = { id: 'x', email: 'm@example.com', status: 'active', tags: [{ name: 'Beta' }, 'User'], open_rate: 0, notes: '', extra_data: { first_name: 'Maya', has_created_note: 'true', signup_date: '2026-03-04' } };
    expect(audiencefulDetails(from)).toEqual([['Status', 'active'], ['Open rate', '0'], ['Has created note', 'Yes'], ['Signup date', new Date(2026, 2, 4).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })]]);
    expect(audiencefulTags(from)).toEqual(new Set(['beta', 'user']));
    expect(audiencefulDetails(null)).toEqual([]);
  });
});
