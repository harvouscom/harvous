/**
 * Connector authentication: an OAuth access token, from our own sign-in (`hvat_…`) or from Clerk.
 * Both are taken whichever one new connections use, so nothing stops in the middle of a conversation.
 *
 * Deliberately separate from `clerkAuth` (server/middleware/auth.ts), which accepts session
 * tokens only and refuses OAuth tokens. The isolation runs both ways: a session token is
 * refused here (`acceptsToken: 'oauth_token'`), and a Connector token can never act as a
 * session on `/api/*`. Cookies are ignored entirely.
 *
 * No live→dev `ClerkUserMapping` merge happens here. It is a heavy write, the final user id
 * is always the token's `sub` anyway, and anyone holding Plus has signed in to the app — where
 * that merge already ran.
 */

import { createHash } from 'node:crypto';
import { createClerkClient } from '@clerk/backend';
import { clerkPublishableKey, connectorResourceUrl, protectedResourceMetadataUrl } from './config';
import { isPersonalToken, resolvePersonalToken } from './tokens';
import { isConnectToken, resolveConnectToken } from '../auth/connect-tokens';

export interface ConnectorAuth {
  userId: string;
  clientId: string;
  scopes: string[];
  token: string;
}

type AuthResult = { ok: true; auth: ConnectorAuth } | { ok: false; reason: 'missing' | 'invalid' };

const CACHE_TTL_MS = 60_000;
const verified = new Map<string, { auth: ConnectorAuth; until: number }>();

function bearerFrom(request: Request): string | null {
  const header = (request.headers.get('authorization') ?? '').split(',')[0].trim();
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

function tokenKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * What kind of token this is, for a log line — never the token itself. Enough to tell an
 * opaque `oat_…` from a JWT, and a JWT Clerk's machine-token check would recognise
 * (`typ: at+jwt`) from one it would silently call a type mismatch.
 */
export function describeTokenShape(token: string): string {
  const parts = token.split('.');
  if (parts.length !== 3) {
    const prefix = token.match(/^[a-z]+_/i)?.[0] ?? 'none';
    return `opaque prefix=${prefix} len=${token.length}`;
  }
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { typ?: string; alg?: string };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    return [
      'jwt',
      `typ=${header.typ ?? 'none'}`,
      `alg=${header.alg ?? 'none'}`,
      `aud=${payload.aud == null ? 'none' : 'present'}`,
      `client_id=${payload.client_id == null ? 'none' : 'present'}`,
      `sub=${payload.sub == null ? 'none' : 'present'}`,
    ].join(' ');
  } catch {
    return 'jwt unparseable';
  }
}

/** `exp` and `aud` from a JWT access token Clerk has already verified; null for opaque tokens. */
function jwtClaims(token: string): { exp?: number; aud?: string | string[] } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: number;
      aud?: string | string[];
    };
  } catch {
    return null;
  }
}

/**
 * Audience binding (RFC 8707). When the token names an audience, it must name this server,
 * so a token minted for some other resource on the same Clerk instance is refused. Tokens
 * that carry no audience are accepted: Clerk does not yet stamp one on dynamically
 * registered clients' opaque tokens, and those are scoped to this Clerk instance regardless.
 */
export function audienceAllows(aud: string | string[] | undefined, resourceUrl: string): boolean {
  if (aud == null) return true;
  const list = Array.isArray(aud) ? aud : [aud];
  const want = resourceUrl.replace(/\/+$/, '');
  return list.some((a) => a.replace(/\/+$/, '') === want);
}

let clerkClient: ReturnType<typeof createClerkClient> | null = null;
function clerk() {
  const secretKey = process.env.CLERK_SECRET_KEY;
  const publishableKey = clerkPublishableKey();
  if (!secretKey || !publishableKey) {
    throw new Error('[connector] CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY are required');
  }
  clerkClient ??= createClerkClient({ secretKey, publishableKey });
  return clerkClient;
}

export async function authenticateConnectorRequest(request: Request, now = Date.now()): Promise<AuthResult> {
  const token = bearerFrom(request);
  if (!token) return { ok: false, reason: 'missing' };

  const key = tokenKey(token);
  const cached = verified.get(key);
  if (cached && cached.until > now) return { ok: true, auth: cached.auth };
  if (cached) verified.delete(key);

  // A personal token (Grok Bot, scripts) never goes near Clerk: it is a hash lookup.
  if (isPersonalToken(token)) {
    try {
      const row = await resolvePersonalToken(token);
      if (!row) {
        console.warn('[connector] refused token: unknown or revoked personal token');
        return { ok: false, reason: 'invalid' };
      }
      const auth: ConnectorAuth = { userId: row.userId, clientId: `token:${row.id}`, scopes: [], token };
      verified.set(key, { auth, until: now + CACHE_TTL_MS });
      return { ok: true, auth };
    } catch (error) {
      console.warn('[connector] personal token lookup failed:', error instanceof Error ? error.message : error);
      return { ok: false, reason: 'invalid' };
    }
  }

  if (isConnectToken(token)) {
    try {
      const row = await resolveConnectToken(token, new Date(now));
      if (!row || !audienceAllows(row.resources ?? undefined, connectorResourceUrl())) {
        console.warn('[connector] refused token: unknown, ended or for something else');
        return { ok: false, reason: 'invalid' };
      }
      const auth: ConnectorAuth = { userId: row.userId, clientId: row.clientId, scopes: row.scopes, token };
      verified.set(key, { auth, until: Math.min(now + CACHE_TTL_MS, row.expiresAt.getTime()) });
      return { ok: true, auth };
    } catch (error) {
      console.warn('[connector] token lookup failed:', error instanceof Error ? error.message : error);
      return { ok: false, reason: 'invalid' };
    }
  }

  try {
    let verifiedAuth: { userId: string; clientId: string; scopes: string[] } | null = null;
    const state = await clerk().authenticateRequest(request, { acceptsToken: 'oauth_token' });
    const auth = state.toAuth();
    if (state.isAuthenticated && auth && auth.tokenType === 'oauth_token' && auth.userId && auth.clientId) {
      verifiedAuth = {
        userId: auth.userId,
        clientId: auth.clientId,
        scopes: Array.isArray(auth.scopes) ? auth.scopes : [],
      };
    } else {
      /*
       * Ask Clerk's Backend API, which verifies an OAuth access token whatever its shape.
       *
       * harvous#220: Meta Muse registers itself (DCR), signs in, and then every request was
       * refused here — silently, so the logs said nothing. `authenticateRequest` only treats a
       * JWT as an OAuth token when its header says `typ: at+jwt`, and answers anything else
       * with a quiet "token type mismatch". Claude registers through CIMD and never hit it.
       */
      const why = `reason=${state.reason ?? 'none'} message=${state.message || 'none'} shape=${describeTokenShape(token)}`;
      try {
        const bapi = await clerk().idPOAuthAccessToken.verify(token);
        if (!bapi.revoked && !bapi.expired && bapi.subject && bapi.clientId) {
          verifiedAuth = { userId: bapi.subject, clientId: bapi.clientId, scopes: bapi.scopes ?? [] };
          console.info(`[connector] accepted via backend verify (${why})`);
        } else {
          console.warn(
            `[connector] refused token: backend verify revoked=${bapi.revoked} expired=${bapi.expired} (${why})`,
          );
        }
      } catch (error) {
        console.warn(
          `[connector] refused token: ${error instanceof Error ? error.message : 'backend verify failed'} (${why})`,
        );
      }
      if (!verifiedAuth) return { ok: false, reason: 'invalid' };
    }
    const claims = jwtClaims(token);
    if (!audienceAllows(claims?.aud, connectorResourceUrl())) {
      console.warn('[connector] refused a token issued for another audience');
      return { ok: false, reason: 'invalid' };
    }
    const result: ConnectorAuth = { ...verifiedAuth, token };
    // Never cache past the token's own expiry.
    const expMs = claims?.exp ? claims.exp * 1000 : Infinity;
    verified.set(key, { auth: result, until: Math.min(now + CACHE_TTL_MS, expMs) });
    if (verified.size > 5_000) {
      for (const [k, v] of verified) if (v.until <= now) verified.delete(k);
    }
    return { ok: true, auth: result };
  } catch (error) {
    console.warn('[connector] token verification failed:', error instanceof Error ? error.message : error);
    return { ok: false, reason: 'invalid' };
  }
}

/** RFC 6750 + RFC 9728: tell the client where to find our authorization server. */
export function unauthorizedResponse(reason: 'missing' | 'invalid'): Response {
  const parts = [`resource_metadata="${protectedResourceMetadataUrl()}"`];
  if (reason === 'invalid') parts.push('error="invalid_token"');
  return new Response(
    JSON.stringify({
      error: reason === 'invalid' ? 'invalid_token' : 'unauthorized',
      error_description:
        reason === 'invalid' ? 'The access token is invalid or expired.' : 'Sign in to Harvous to connect.',
    }),
    {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'WWW-Authenticate': `Bearer ${parts.join(', ')}`,
      },
    },
  );
}

/** Test hook: forget verified tokens. */
export function __resetConnectorAuthCache(): void {
  verified.clear();
  clerkClient = null;
}
