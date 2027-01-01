/**
 * Whether this build signs people in with Harvous's own sign-in instead of Clerk.
 *
 * Decided when the app is built (`VITE_BETTER_AUTH=on`, see vite.config.ts), so a build without it
 * carries none of the new code. docs/CLERK_EXIT.md has the order things are switched on in.
 */
declare const __OWN_SIGN_IN__: boolean | undefined;

export const OWN_SIGN_IN: boolean = typeof __OWN_SIGN_IN__ !== 'undefined' && __OWN_SIGN_IN__;

/**
 * Our session cookie can't be read by scripts, so the app leaves this one beside it. It proves
 * nothing and opens nothing. It only says "someone was signed in here", so the app can paint their
 * shell before the server has answered.
 */
export const SIGNED_IN_HINT_COOKIE = 'harvous_in';

export const hasOwnSignedInHint = (cookie: string): boolean => /(?:^|;\s*)harvous_in=1/.test(cookie);
