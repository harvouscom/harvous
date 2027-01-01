/**
 * Connecting an app (Claude, ChatGPT, Cursor) to someone's Harvous with our own sign-in, where Clerk
 * does it today. Loaded only when `CONNECTOR_SIGN_IN=harvous` (config.ts).
 *
 * The app registers itself, sends the person to `/connect` to say yes, and gets an hour-long token
 * it can renew for 90 days. What a token may read is still decided by server/connector/.
 */
import { oauthProvider, oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { connectorResourceUrl } from '../connector/config';
import { connectIssuer } from './config';
import {
  db, and, eq, isNull, lt, notExists,
  AuthConnectAccessTokens, AuthConnectAssertions, AuthConnectClientResources, AuthConnectClients, AuthConnectConsents,
  AuthConnectRefreshTokens, AuthConnectResources,
} from '../db';
import { ACCESS_PREFIX, REFRESH_PREFIX, hashConnectToken } from './connect-tokens';

const MINUTE = 60;
const DAY = 86_400;

/** Claude and ChatGPT ask from a few shared addresses, so per-address limits have to be loose. */
const perMinute = (max: number) => ({ window: MINUTE, max });

export const connectTables = {
  oauthClient: AuthConnectClients,
  oauthResource: AuthConnectResources,
  oauthClientResource: AuthConnectClientResources,
  oauthRefreshToken: AuthConnectRefreshTokens,
  oauthAccessToken: AuthConnectAccessTokens,
  oauthConsent: AuthConnectConsents,
  oauthClientAssertion: AuthConnectAssertions,
};

export const connectPlugins = () => [
  oauthProvider({
    // One page does both: it sends someone signed out to sign in and come back.
    loginPage: '/connect',
    consentPage: '/connect',
    signedQueryExpiresIn: 30 * MINUTE,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    grantTypes: ['authorization_code', 'refresh_token'],
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    // Cursor and other apps on a computer leave out that they are one.
    clientRegistrationDefaultApplicationType: 'infer',
    resources: [{ identifier: connectorResourceUrl(), name: 'Harvous' }],
    enforcePerClientResources: false,
    disableJwtPlugin: true,
    accessTokenExpiresIn: 60 * MINUTE,
    refreshTokenExpiresIn: 90 * DAY,
    // An app that loses the answer to a renewal can ask again without being disconnected.
    refreshTokenReuseInterval: 30,
    storeTokens: { hash: async (token) => hashConnectToken(token) },
    prefix: { opaqueAccessToken: ACCESS_PREFIX, refreshToken: REFRESH_PREFIX },
    rateLimit: {
      token: perMinute(600), register: perMinute(60), authorize: perMinute(120), revoke: perMinute(120), userinfo: perMinute(300),
    },
  }),
  cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
];

/** What an app or the `/connect` page may call. The library's other routes manage apps, which nobody does here. */
const OPEN = new Set(['authorize', 'token', 'register', 'revoke', 'userinfo', 'public-client', 'consent']);
/** Called by apps, from any website or none. They prove themselves, so a browser's cookies must not count. */
const FROM_APPS = new Set(['token', 'register', 'revoke']);

const PREFIX = '/api/auth/oauth2/';
const stepOf = (path: string) => (path.startsWith(PREFIX) ? path.slice(PREFIX.length) : null);

/** Changes a request on its way to the library, or null when the path isn't one we offer. */
export function connectRequest(request: Request): Request | null {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/auth/admin/')) return null;
  const step = stepOf(url.pathname);
  if (step === null) return request;
  if (!OPEN.has(step)) return null;
  if (FROM_APPS.has(step)) {
    const headers = new Headers(request.headers);
    for (const name of ['cookie', 'origin', 'referer']) headers.delete(name);
    return new Request(request, { headers });
  }
  if (step !== 'authorize') return request;
  if (request.method !== 'GET') return null;
  // Always ask the person. An app on a computer can't prove which app it is, so an earlier yes
  // must not let another one in quietly.
  url.searchParams.set('prompt', 'consent');
  url.searchParams.delete('max_age');
  // Without this an app is cut off after an hour.
  const scope = url.searchParams.get('scope');
  if (scope && !scope.split(' ').includes('offline_access')) url.searchParams.set('scope', `${scope} offline_access`);
  return new Request(url, request);
}

/**
 * The question, packed into one value on its way to `/connect`. It is signed, and the app's router
 * rewrites a query it recognises (numbers, repeats), which would break the signature.
 */
export function connectAnswer(response: Response): Response {
  const location = response.headers.get('location');
  const page = location ? new URL(location, connectIssuer()) : null;
  if (page?.pathname !== '/connect' || page.origin !== new URL(connectIssuer()).origin) return response;
  const headers = new Headers(response.headers);
  headers.set('location', `/connect?ask=${Buffer.from(page.search.slice(1)).toString('base64url')}`);
  return new Response(null, { status: response.status, headers });
}

/** What apps read first, to learn where to register and sign in. */
export async function connectServerMetadata(request: Request): Promise<Response> {
  const { getBetterAuth } = await import('./better-auth');
  const auth = getBetterAuth() as unknown as Parameters<typeof oauthProviderAuthServerMetadata>[0];
  return oauthProviderAuthServerMetadata(auth)(request);
}

let clearedAt = 0;
/** Once a day, drop ended tokens and apps that registered and were never used. */
export async function clearOldConnections(now = new Date()): Promise<void> {
  if (now.getTime() - clearedAt < DAY * 1000) return;
  clearedAt = now.getTime();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY * 1000);
  await db.delete(AuthConnectAccessTokens).where(lt(AuthConnectAccessTokens.expiresAt, daysAgo(1)));
  await db.delete(AuthConnectRefreshTokens).where(lt(AuthConnectRefreshTokens.expiresAt, daysAgo(1)));
  await db.delete(AuthConnectAssertions).where(lt(AuthConnectAssertions.expiresAt, daysAgo(1)));
  await db.delete(AuthConnectClients).where(and(
    lt(AuthConnectClients.createdAt, daysAgo(30)),
    isNull(AuthConnectClients.userId),
    notExists(db.select({ id: AuthConnectConsents.id }).from(AuthConnectConsents).where(eq(AuthConnectConsents.clientId, AuthConnectClients.clientId))),
    notExists(db.select({ id: AuthConnectRefreshTokens.id }).from(AuthConnectRefreshTokens).where(eq(AuthConnectRefreshTokens.clientId, AuthConnectClients.clientId))),
  ));
}
