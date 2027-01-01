import { describe, expect, it, vi } from 'vitest';
import { signInMoveCallout } from '../sign-in-move-callout';

const now = Date.parse('2027-02-01T12:00:00Z');
describe('the note that sign-in is moving', () => {
  it('names the day and the address they will sign in with', () => {
    const card = signInMoveCallout('2027-03-01', 'ruth@example.com', {}, now)!;
    expect(card.title).toBe('Sign-in is changing on March 1');
    expect(card.body).toContain('ruth@example.com');
    const openSettings = vi.fn();
    card.secondary!.run({ openSettings } as never);
    expect(openSettings).toHaveBeenCalledWith('settings/account');
  });

  it('stays away without a date, without an address, once answered, and from the day itself', () => {
    expect(signInMoveCallout(undefined, 'r@x.com', {}, now)).toBeNull();
    expect(signInMoveCallout('2027-03-01', undefined, {}, now)).toBeNull();
    expect(signInMoveCallout('2027-03-01', 'r@x.com', { 'sign-in-move': '2027-01-31T00:00:00Z' }, now)).toBeNull();
    expect(signInMoveCallout('2027-03-01', 'r@x.com', {}, Date.parse('2027-03-01T00:00:00Z'))).toBeNull();
  });
});
