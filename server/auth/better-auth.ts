/**
 * Harvous's own sign-in, on Better Auth: emailed codes, passkeys and passwords.
 *
 * Loaded only when `BETTER_AUTH=on` (config.ts). While it runs beside Clerk, server/middleware/auth.ts
 * accepts either session.
 *
 * Choices worth knowing:
 * - **A new account always starts with an emailed code.** Password sign-up is off, because it makes
 *   an account before the address is proven. A password or passkey is added once signed in.
 * - **Nobody starts an account by mistake.** A code for an address nobody has used only makes an
 *   account when the request says `startFresh`, which the app sends once they have been asked.
 * - **An address is checked against Clerk before it can start a new account** (clerk-people.ts), so
 *   someone returning finds their notes and not an empty Harvous.
 * - **Sessions last a year**, renewed as they are used.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { APIError, createAuthEndpoint, createAuthMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { generateRandomString } from 'better-auth/crypto';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { passkey } from '@better-auth/passkey';
import { z } from 'zod';
import { db, AuthAccounts, AuthPasskeys, AuthSessions, AuthUsers, AuthVerifications } from '../db';
import { personJoinedOrChanged } from '../utils/email-contacts';
import { AUTH_COOKIE_PREFIX, isOwnConnectorSignIn } from './config';
import { authUserIdForOtherEmail } from './clerk-people';
import { connectPlugins, connectTables } from './connect';
import { sendCodeEmail } from './sign-in-email';

const DAY = 86_400;
const CODE_MINUTES = 10;
export const MIN_PASSWORD_LENGTH = 10;
/** Set by the route from the address it trusts; anything a caller sends under this name is replaced. */
export const CLIENT_IP_HEADER = 'x-harvous-client-ip';

/** `user_` is load-bearing: child notebooks, referral codes and the log scrubber all look for it. */
export const newUserId = () => `user_${generateRandomString(27, 'a-z', 'A-Z', '0-9')}`;

/**
 * Per-address limits. Better Auth's own limits count by IP, which a caller can change; these are
 * what protect one person's inbox and password. In memory: the API runs on one machine.
 */
const LIMITS: Record<string, { max: number; windowMs: number }> = {
  '/email-otp/send-verification-otp': { max: 5, windowMs: 15 * 60_000 },
  '/email-otp/request-password-reset': { max: 5, windowMs: 15 * 60_000 },
  '/sign-in/email-otp': { max: 15, windowMs: 15 * 60_000 },
  '/email-otp/check-verification-otp': { max: 15, windowMs: 15 * 60_000 },
  '/email-otp/reset-password': { max: 15, windowMs: 15 * 60_000 },
  '/sign-in/email': { max: 10, windowMs: 15 * 60_000 },
  // Codes sent from Settings, counted for the person asking and for the address (own-account.ts).
  '/own-account/code': { max: 5, windowMs: 15 * 60_000 },
  '/own-account/photo': { max: 20, windowMs: 60 * 60_000 },
};
const attempts = new Map<string, { count: number; resetAt: number }>();

export function takeAttempt(path: string, email: string, now = Date.now()): boolean {
  const limit = LIMITS[path];
  if (!limit) return true;
  if (attempts.size > 5_000) for (const [key, seen] of attempts) if (seen.resetAt <= now) attempts.delete(key);
  const key = `${path}:${email.trim().toLowerCase()}`;
  const seen = attempts.get(key);
  if (!seen || seen.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + limit.windowMs });
    return true;
  }
  seen.count += 1;
  return seen.count <= limit.max;
}

/** Test hook. */
export const __resetAttempts = () => attempts.clear();

/** Better Auth logs a failed email and answers "sent" anyway. This carries the truth back out. */
const currentRequest = new AsyncLocalStorage<{ codeNotSent: boolean }>();

export async function handleAuthRequest(request: Request): Promise<Response> {
  const state = { codeNotSent: false };
  const response = await currentRequest.run(state, () => getBetterAuth().handler(request));
  if (!state.codeNotSent) return response;
  return Response.json({ code: 'CODE_NOT_SENT', message: 'We couldn’t send your code. Try again in a moment.' }, { status: 503 });
}

const ATTRIBUTION_KEYS = ['marketingAudience', 'marketingUseCase', 'marketingSource'] as const;

/** Which page on harvous.com they came from, as the app sends it. Anything unexpected is dropped. */
export function readAttribution(body: unknown): Record<string, string> | null {
  const given = (body as { attribution?: Record<string, unknown> } | undefined)?.attribution;
  const kept: Record<string, string> = {};
  for (const key of ATTRIBUTION_KEYS) {
    const value = given?.[key];
    if (typeof value === 'string' && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) kept[key] = value;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

type AdapterFactory = ReturnType<typeof drizzleAdapter>;

/**
 * The database, with one addition: when a lookup by email finds nobody, ask whether the address is
 * someone's extra one, or belongs to a Clerk account not brought across yet. Every way of signing
 * in looks people up through here, so none of them can miss it.
 */
const withKnownPeople = (factory: AdapterFactory): AdapterFactory => (options) => {
  const adapter = factory(options);
  const findOne: typeof adapter.findOne = async <T>(query: Parameters<typeof adapter.findOne>[0]) => {
    const found = await adapter.findOne<T>(query);
    const [by, ...more] = query.where;
    if (found || query.model !== 'user' || by?.field !== 'email' || more.length > 0 || typeof by.value !== 'string') return found;
    const userId = await authUserIdForOtherEmail(by.value);
    if (!userId) return null;
    const user = await adapter.findOne<T>({ ...query, where: [{ field: 'id', value: userId }] });
    // Better Auth drops a result whose address isn't the one it asked for.
    return user ? { ...user, email: by.value } : null;
  };
  return { ...adapter, findOne };
};

const appOrigin = () => (process.env.PUBLIC_APP_ORIGIN?.trim() || 'https://app.harvous.com').replace(/\/+$/, '');

function build() {
  const connecting = isOwnConnectorSignIn();
  const origin = appOrigin();
  const options = {
    appName: 'Harvous',
    baseURL: origin,
    basePath: '/api/auth',
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    // Settings does these itself (server/routes/own-account.ts), and asks for a recent sign-in first.
    // `/update-user` would let someone point their photo, which other people load, at any server.
    disabledPaths: ['/passkey/delete-passkey', '/passkey/update-passkey', '/change-password', '/update-user'],
    database: withKnownPeople(
      drizzleAdapter(db, {
        provider: 'pg',
        schema: { user: AuthUsers, session: AuthSessions, account: AuthAccounts, verification: AuthVerifications, passkey: AuthPasskeys, ...(connecting ? connectTables : {}) },
      }),
    ),
    user: {
      additionalFields: {
        firstName: { type: 'string', required: false },
        lastName: { type: 'string', required: false },
        // Who had Harvous 3, so the app knows whom to greet.
        importedFromClerkAt: { type: 'date', required: false, input: false },
      },
    },
    session: { expiresIn: 365 * DAY, updateAge: DAY },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      revokeSessionsOnPasswordReset: true,
    },
    rateLimit: {
      enabled: true,
      // Better Auth's defaults allow about three tries a minute per IP. A church shares one IP, and
      // a whole room may sign in at once; `LIMITS` is what guards each person.
      customRules: {
        '/sign-in/*': { window: 60, max: 60 },
        '/email-otp/*': { window: 60, max: 60 },
      },
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: ({ model }) => (model === 'user' ? newUserId() : generateRandomString(32, 'a-z', 'A-Z', '0-9')) },
    },
    databaseHooks: {
      user: {
        // Only for someone new. People brought across from Clerk never pass through here.
        create: {
          before: async (_user, ctx) => {
            if ((ctx?.body as { startFresh?: unknown } | undefined)?.startFresh !== true) {
              throw new APIError('CONFLICT', { code: 'FIRST_TIME', message: 'There is no account for this email yet.' });
            }
          },
          after: async (user, ctx) => {
            const { firstName, lastName } = user as { firstName?: string | null; lastName?: string | null };
            await personJoinedOrChanged({
              userId: user.id, email: user.email, firstName, lastName, emailVerified: user.emailVerified,
              signupAttribution: readAttribution(ctx?.body),
            }).catch((error) => {
              console.error('[auth] email list update failed', error instanceof Error ? error.message : error);
            });
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email === 'string' && !takeAttempt(ctx.path, email)) {
          throw new APIError('TOO_MANY_REQUESTS', { message: 'Too many tries. Wait a few minutes and try again.' });
        }
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp, type }) => {
          try {
            await sendCodeEmail({ to: email, code: otp, purpose: type, minutes: CODE_MINUTES, appOrigin: origin });
          } catch (error) {
            const request = currentRequest.getStore();
            // Only for sign-in, which emails anyone who asks. A password reset emails only people
            // with an account, so its failures would say who has one.
            if (request && type === 'sign-in') request.codeNotSent = true;
            throw error;
          }
        },
      }),
      passkey({ rpID: new URL(origin).hostname, rpName: 'Harvous', origin }),
      ...(connecting ? connectPlugins() : []),
      {
        id: 'harvous-move',
        endpoints: {
          /**
           * Hands a session to someone we already know is signed in, so the move from Clerk asks
           * nothing of them. Server only: it has no address on the web, and the one caller
           * (server/routes/auth.ts) has just checked their Clerk session.
           */
          startSessionFor: createAuthEndpoint.serverOnly(
            { method: 'POST', body: z.object({ userId: z.string() }) },
            async (ctx) => {
              const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
              if (!user) throw new APIError('NOT_FOUND');
              const session = await ctx.context.internalAdapter.createSession(user.id);
              await setSessionCookie(ctx, { session, user });
              return ctx.json({ success: true });
            },
          ),
        },
      },
    ],
  } satisfies BetterAuthOptions;
  return betterAuth(options);
}

let instance: ReturnType<typeof build> | null = null;
export const getBetterAuth = () => (instance ??= build());

/** Test hook: read the environment again. */
export const __resetBetterAuth = () => { instance = null; };

/** The user id behind our session cookie, or null. */
export async function ownSessionUserId(headers: Headers): Promise<string | null> {
  const session = await getBetterAuth().api.getSession({ headers, query: { disableRefresh: true } });
  return session?.user.id ?? null;
}
