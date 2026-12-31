/**
 * Whether Harvous's own sign-in (Better Auth) is on. Off unless `BETTER_AUTH=on` and
 * `BETTER_AUTH_SECRET` are both set on Fly; see docs/CLERK_EXIT.md.
 *
 * Apart from better-auth.ts so that a request with the setting off loads none of the library.
 */
export const AUTH_COOKIE_PREFIX = 'harvous';

export function isBetterAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BETTER_AUTH?.trim() === 'on' && Boolean(env.BETTER_AUTH_SECRET?.trim());
}

/** Whether the request carries our session cookie at all, before paying for a lookup. */
export function hasOwnSessionCookie(cookieHeader: string | undefined): boolean {
  return /(?:^|;\s*)(?:__Secure-)?harvous\.session_token=/.test(cookieHeader ?? '');
}
