import type { Callout } from './callout-registry';

/** The key in the account's seen record. Its time says when this member was told. */
export const SIGN_IN_MOVE_ID = 'sign-in-move';

/** The day Harvous's own sign-in takes over (YYYY-MM-DD), set when the app is built. Unset, nobody is told anything. */
export const SIGN_IN_MOVES_ON: string | undefined = import.meta.env.VITE_SIGN_IN_MOVES_ON || undefined;

/** A whole calendar day, read the same in every time zone. */
export function dayLabel(day: string, year = false): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });
}

/**
 * "Sign-in is changing on March 1": for every signed-in member from the release that carries the date
 * until that day, once each. Nothing is asked of them. The one useful thing they can do is make sure
 * the address is one they can still open, since that is how they'll get in.
 */
export function signInMoveCallout(
  movesOn: string | undefined,
  email: string | null | undefined,
  seen: Record<string, string> | undefined,
  now = Date.now(),
): Callout | null {
  if (!movesOn || !email || seen?.[SIGN_IN_MOVE_ID] || !(now < Date.parse(`${movesOn}T00:00:00Z`))) return null;
  return {
    id: SIGN_IN_MOVE_ID,
    title: `Sign-in is changing on ${dayLabel(movesOn)}`,
    body: `Your account moves over by itself, and your notes stay put. We’ll use ${email} to sign you in. Is that still right?`,
    illustration: 'sign-in',
    action: { label: 'Got it', run: () => {} },
    secondary: { label: 'Change email', run: (ctx) => ctx.openSettings('settings/account') },
    audience: 'members',
    priority: 110,
  };
}
