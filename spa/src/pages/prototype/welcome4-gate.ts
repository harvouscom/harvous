/**
 * Who the Harvous 4 opening shows itself to: everyone who had Harvous before it, once per account.
 *
 * "Before it" is not a date. Harvous 4 arrives together with its own sign-in, and the server marks
 * each account it brought across from the old one. Anyone without the mark started with 4.
 */
export const WELCOME_4_SEEN_KEY = 'welcome@4';

/** The mark is on our own session's user (own-sign-in/clerk-hooks), never on a Clerk one. */
export const hadHarvousBefore = (user: unknown): boolean =>
  Boolean((user as { cameFromClerk?: boolean } | null | undefined)?.cameFromClerk);

export function shouldOpenWelcome4(input: {
  /** Signed in and not a guest. */
  signedIn: boolean;
  /** The account itself answered, not just this device's copy. */
  hydrated: boolean;
  hadHarvousBefore: boolean;
  seen: Record<string, string> | undefined;
}): boolean {
  return input.signedIn && input.hydrated && input.hadHarvousBefore && !input.seen?.[WELCOME_4_SEEN_KEY];
}
