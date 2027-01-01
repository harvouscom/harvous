/**
 * Reading the tokens our own sign-in gives to connected apps. Apart from connect.ts, because this
 * runs on each Connector call and needs none of the library that issues them.
 */
import { createHash } from 'node:crypto';
import { db, eq, first, AuthConnectAccessTokens } from '../db';

export const ACCESS_PREFIX = 'hvat_';
export const REFRESH_PREFIX = 'hvrt_';

/** How a token is stored. The prefix is taken off first. */
export const hashConnectToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const isConnectToken = (token: string) => token.startsWith(ACCESS_PREFIX);

/** Who a token speaks for, or null when it is unknown, ended or taken back. */
export async function resolveConnectToken(token: string, now = new Date()) {
  const row = first(
    await db
      .select({
        userId: AuthConnectAccessTokens.userId,
        clientId: AuthConnectAccessTokens.clientId,
        scopes: AuthConnectAccessTokens.scopes,
        resources: AuthConnectAccessTokens.resources,
        expiresAt: AuthConnectAccessTokens.expiresAt,
        revoked: AuthConnectAccessTokens.revoked,
      })
      .from(AuthConnectAccessTokens)
      .where(eq(AuthConnectAccessTokens.token, hashConnectToken(token.slice(ACCESS_PREFIX.length))))
      .limit(1),
  );
  if (!row?.userId || row.revoked || row.expiresAt <= now) return null;
  return { ...row, userId: row.userId };
}
