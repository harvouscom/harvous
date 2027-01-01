/**
 * An app connecting to someone's Harvous with our own sign-in, as Claude and Cursor do it: register,
 * ask, get a yes, swap the code for a token, call the Connector, renew, be taken away.
 *
 * Runs only with AUTH_TEST_DATABASE_URL, like better-auth.integration.test.ts.
 */
import { createHash, randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.AUTH_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});
const mail = vi.hoisted(() => ({ code: '' }));
vi.mock('../sign-in-email', () => ({ sendCodeEmail: async ({ code }: { code: string }) => void (mail.code = code) }));

import { Hono } from 'hono';
import { db, eq, AuthConnectAccessTokens, AuthConnectRefreshTokens, AuthUsers } from '../../db';
import connector from '../../connector/mcp-route';
import { authenticateConnectorRequest, __resetConnectorAuthCache } from '../../connector/auth';
import { csrfProtection } from '../../middleware/csrf';
import { clerkAuth } from '../../middleware/auth';
import authRoutes from '../../routes/auth';
import { deleteOwnSignIn } from '../../utils/delete-account';
import { __resetAttempts, __resetBetterAuth } from '../better-auth';

const run = LOCAL ? describe : describe.skip;
const ORIGIN = 'https://app.harvous.com';
const RESOURCE = 'https://mcp.harvous.com/mcp';
const BACK = 'http://127.0.0.1:43111/callback';
const app = new Hono();
app.use('/api/*', csrfProtection);
app.use('/api/*', clerkAuth);
app.route('/', authRoutes);
app.route('/', connector);

let n = 0;
let ip = '';
const call = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  app.request(`${ORIGIN}${path}`, { ...init, headers: { 'X-Forwarded-For': ip, ...init.headers } });
const json = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
const form = (path: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', body: new URLSearchParams(body).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } });

async function signIn() {
  const email = `connect-${Date.now().toString(36)}-${++n}@example.com`;
  await json('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' }, { Origin: ORIGIN });
  const res = await json('/api/auth/sign-in/email-otp', { email, otp: mail.code, startFresh: true }, { Origin: ORIGIN });
  expect(res.status).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  return { userId: user.id, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

async function register(over: Record<string, unknown> = {}) {
  const res = await json('/api/auth/oauth2/register', {
    client_name: 'Test App', redirect_uris: [BACK], token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], ...over,
  }, { Origin: 'https://some-web-app.example' });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  return ((await res.json()) as { client_id: string }).client_id;
}

const verifier = randomBytes(32).toString('base64url');
function askUrl(clientId: string, over: Record<string, string> = {}) {
  return `/api/auth/oauth2/authorize?${new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: BACK, state: 'st', scope: 'profile email', resource: RESOURCE,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...over,
  })}`;
}
const asking = (pageUrl: string) => Buffer.from(new URL(pageUrl, ORIGIN).searchParams.get('ask')!, 'base64url').toString();
const answer = (pageUrl: string, cookie: string, accept = true) =>
  json('/api/auth/oauth2/consent', { accept, oauth_query: asking(pageUrl) }, { Cookie: cookie, Origin: ORIGIN });

async function connect() {
  const person = await signIn();
  const clientId = await register();
  const asked = await call(askUrl(clientId), { headers: { Cookie: person.cookie } });
  const page = asked.headers.get('location')!;
  const { url } = (await (await answer(page, person.cookie)).json()) as { url: string };
  const res = await form('/api/auth/oauth2/token', {
    grant_type: 'authorization_code', code: new URL(url).searchParams.get('code')!, redirect_uri: BACK, client_id: clientId, code_verifier: verifier, resource: RESOURCE,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return { ...person, clientId, page, url, tokens: (await res.json()) as { access_token: string; refresh_token: string; expires_in: number } };
}
const whose = async (token: string) => {
  __resetConnectorAuthCache();
  return authenticateConnectorRequest(new Request(RESOURCE, { method: 'POST', headers: { authorization: `Bearer ${token}` } }));
};
const renew = (clientId: string, token: string) =>
  form('/api/auth/oauth2/token', { grant_type: 'refresh_token', refresh_token: token, client_id: clientId, resource: RESOURCE });

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH', 'on');
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-that-is-long-enough-for-the-check');
  vi.stubEnv('CONNECTOR_SIGN_IN', 'harvous');
  vi.stubEnv('CONNECTOR_RESOURCE_URL', RESOURCE);
  vi.stubEnv('CLERK_SECRET_KEY', '');
  vi.stubEnv('PUBLIC_APP_ORIGIN', ORIGIN);
  vi.stubEnv('CSRF_ENFORCE', 'true');
  ip = `203.0.113.${++n % 250}`;
  __resetAttempts();
  __resetBetterAuth();
  __resetConnectorAuthCache();
});

run('connecting an app with our own sign-in', () => {
  it('tells an app where to go, by every address it may look at', async () => {
    const resource = (await (await call('/.well-known/oauth-protected-resource/mcp')).json()) as Record<string, unknown>;
    expect(resource).toMatchObject({ resource: RESOURCE, authorization_servers: [`${ORIGIN}/api/auth`] });
    for (const path of ['/.well-known/oauth-authorization-server/api/auth', '/.well-known/openid-configuration/api/auth', '/api/auth/.well-known/openid-configuration', '/.well-known/oauth-authorization-server']) {
      const res = await call(path);
      expect(res.status, path).toBe(200);
      expect(await res.json(), path).toMatchObject({
        issuer: `${ORIGIN}/api/auth`,
        authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
        token_endpoint: `${ORIGIN}/api/auth/oauth2/token`,
        registration_endpoint: `${ORIGIN}/api/auth/oauth2/register`,
        code_challenge_methods_supported: ['S256'],
        client_id_metadata_document_supported: true,
      });
    }
  });

  it('goes from asking to reading, and keeps working after it renews', async () => {
    const { userId, clientId, page, url, tokens } = await connect();
    expect(new URL(page, ORIGIN).pathname).toBe('/connect');
    expect(new URL(url).searchParams.get('state')).toBe('st');
    expect(tokens.access_token).toMatch(/^hvat_/);
    expect(tokens.refresh_token).toMatch(/^hvrt_/);
    expect(tokens.expires_in).toBe(3600);
    expect(await whose(tokens.access_token)).toMatchObject({ ok: true, auth: { userId, clientId } });

    const [row] = await db.select().from(AuthConnectAccessTokens).where(eq(AuthConnectAccessTokens.userId, userId));
    expect(tokens.access_token).not.toContain(row!.token);

    const res = await renew(clientId, tokens.refresh_token);
    expect(res.status).toBe(200);
    const next = (await res.json()) as { access_token: string };
    expect(await whose(next.access_token)).toMatchObject({ ok: true, auth: { userId } });
  });

  it('opens the Connector itself', async () => {
    const { tokens } = await connect();
    const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Test', version: '1' } } };
    const ok = await json('/mcp', initialize, { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json, text/event-stream' });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('"Harvous"');
    expect((await json('/mcp', initialize, { Authorization: 'Bearer hvat_nope' })).status).toBe(401);
  });

  it('sends someone signed out to the same page, and takes their yes once they are in', async () => {
    const clientId = await register();
    const asked = await call(askUrl(clientId));
    const page = asked.headers.get('location')!;
    expect(new URL(page, ORIGIN).pathname).toBe('/connect');
    const { cookie } = await signIn();
    const { url } = (await (await answer(page, cookie)).json()) as { url: string };
    expect(new URL(url).searchParams.get('code')).toBeTruthy();
  });

  it('asks every time, even when the app asks it not to', async () => {
    const { cookie, clientId } = await connect();
    for (const prompt of ['none', 'login', '']) {
      const again = await call(askUrl(clientId, prompt ? { prompt } : {}), { headers: { Cookie: cookie } });
      expect(new URL(again.headers.get('location')!, ORIGIN).pathname).toBe('/connect');
    }
  });

  it('takes no for an answer, and sends nobody to an address the app didn’t register', async () => {
    const { cookie } = await signIn();
    const clientId = await register();
    const page = (await call(askUrl(clientId), { headers: { Cookie: cookie } })).headers.get('location')!;
    const { url } = (await (await answer(page, cookie, false)).json()) as { url: string };
    expect(url).toContain('error=access_denied');
    expect((await json('/api/auth/oauth2/consent', { accept: true, oauth_query: asking(page).replace(clientId, 'someone-else') }, { Cookie: cookie, Origin: ORIGIN })).status).toBe(400);

    const elsewhere = await call(askUrl(clientId, { redirect_uri: 'https://evil.example/cb' }), { headers: { Cookie: cookie } });
    expect(elsewhere.headers.get('location') ?? '').not.toMatch(/^https:\/\/evil\.example/);
  });

  it('needs a yes from our own page', async () => {
    const { cookie } = await signIn();
    const page = (await call(askUrl(await register()), { headers: { Cookie: cookie } })).headers.get('location')!;
    const res = await json('/api/auth/oauth2/consent', { accept: true, oauth_query: asking(page) }, { Cookie: cookie, Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('stays connected when they sign out of the website, and ends with the account', async () => {
    const { userId, cookie, clientId, tokens } = await connect();
    expect((await json('/api/auth/sign-out', {}, { Cookie: cookie, Origin: ORIGIN })).status).toBe(200);
    const res = await renew(clientId, tokens.refresh_token);
    expect(res.status).toBe(200);
    const next = (await res.json()) as { access_token: string; refresh_token: string };
    expect(await whose(next.access_token)).toMatchObject({ ok: true, auth: { userId } });

    await deleteOwnSignIn(userId);
    expect(await whose(next.access_token)).toEqual({ ok: false, reason: 'invalid' });
    expect((await renew(clientId, next.refresh_token)).status).toBe(400);
    expect(await db.select().from(AuthConnectRefreshTokens).where(eq(AuthConnectRefreshTokens.userId, userId))).toEqual([]);
    expect(await db.select().from(AuthUsers).where(eq(AuthUsers.id, userId))).toEqual([]);
  });

  it('stops when the app gives its token back, or the hour is up', async () => {
    const { userId, clientId, tokens } = await connect();
    await db.update(AuthConnectAccessTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(AuthConnectAccessTokens.userId, userId));
    expect(await whose(tokens.access_token)).toEqual({ ok: false, reason: 'invalid' });
    expect((await form('/api/auth/oauth2/revoke', { token: tokens.refresh_token, token_type_hint: 'refresh_token', client_id: clientId })).status).toBe(200);
    expect((await renew(clientId, tokens.refresh_token)).status).toBe(400);
  });

  it('offers none of the library’s routes for managing apps', async () => {
    const { cookie } = await signIn();
    for (const path of ['/api/auth/oauth2/create-client', '/api/auth/oauth2/get-clients', '/api/auth/admin/oauth2/create-client', '/api/auth/oauth2/introspect']) {
      expect((await json(path, {}, { Cookie: cookie, Origin: ORIGIN })).status, path).toBe(404);
    }
  });

  it('is not there until it is switched on', async () => {
    vi.stubEnv('CONNECTOR_SIGN_IN', '');
    __resetBetterAuth();
    expect((await json('/api/auth/oauth2/register', { redirect_uris: [BACK] })).status).toBe(404);
    expect((await call('/.well-known/oauth-authorization-server/api/auth')).status).toBe(404);
  });
});
