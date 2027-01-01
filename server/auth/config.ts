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

/** Whether apps connect with our own sign-in. Only once the released app has it, or nobody could say yes. */
export function isOwnConnectorSignIn(env: NodeJS.ProcessEnv = process.env): boolean {
  return isBetterAuthEnabled(env) && env.CONNECTOR_SIGN_IN?.trim() === 'harvous';
}

/** Our sign-in's name as an authorization server. Apps compare it letter for letter. */
export const connectIssuer = (env: NodeJS.ProcessEnv = process.env) =>
  `${(env.PUBLIC_APP_ORIGIN?.trim() || 'https://app.harvous.com').replace(/\/+$/, '')}/api/auth`;
