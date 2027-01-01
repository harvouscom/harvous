import { describe, expect, it } from 'vitest';
import { harvous4Callout } from '../callouts/PrototypeFeatureCallout';
import { CALLOUT_RETIRED_AT, lastSeenAt } from '../callouts/callout-registry';
import { WELCOME_4_SEEN_KEY, shouldOpenWelcome4 } from '../welcome4-gate';

const due = { signedIn: true, hydrated: true, hadHarvousBefore: true, seen: {} };

describe('the Harvous 4 opening', () => {
  it('opens for someone who had Harvous 3', () => expect(shouldOpenWelcome4(due)).toBe(true));
  it('stays away from everyone else', () => {
    expect(shouldOpenWelcome4({ ...due, hadHarvousBefore: false })).toBe(false);
    expect(shouldOpenWelcome4({ ...due, signedIn: false })).toBe(false);
    expect(shouldOpenWelcome4({ ...due, hydrated: false })).toBe(false);
  });
  it('opens once, then leaves its card', () => {
    const seen = { [WELCOME_4_SEEN_KEY]: CALLOUT_RETIRED_AT };
    expect(shouldOpenWelcome4({ ...due, seen })).toBe(false);
    expect(harvous4Callout({})).toBeNull();
    expect(harvous4Callout(seen)?.id).toBe('harvous-4');
    expect(harvous4Callout({ ...seen, 'harvous-4': '2027-02-01T00:00:00.000Z' })).toBeNull();
  });
  it('does not start the quiet day that would hold its card back', () => {
    expect(Date.now() - lastSeenAt({ [WELCOME_4_SEEN_KEY]: CALLOUT_RETIRED_AT })).toBeGreaterThan(86_400_000);
  });
});
