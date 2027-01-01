/**
 * A short-lived token for opening a live-updates socket.
 *
 * A browser can't put headers on a WebSocket, and the Worker ignores cookies there on purpose: a
 * cookie is sent whichever site opens the socket. So the app asks for one of these first. It says
 * only who is asking, lasts two minutes, and is accepted in one place, /api/realtime/authorize.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const PREFIX = 'hvlive_';
const LIFETIME_MS = 2 * 60_000;

const sign = (body: string, secret: string) =>
  createHmac('sha256', createHmac('sha256', secret).update('harvous live updates').digest())
    .update(body)
    .digest('base64url');

export const isLiveToken = (token: string | null): token is string => Boolean(token?.startsWith(PREFIX));

export function createLiveToken(userId: string, now = Date.now(), secret = process.env.BETTER_AUTH_SECRET!): string {
  const body = `${userId}.${now + LIFETIME_MS}`;
  return `${PREFIX}${body}.${sign(body, secret)}`;
}

/** The user id, or null when the token is old or not ours. */
export function readLiveToken(token: string, now = Date.now(), secret = process.env.BETTER_AUTH_SECRET): string | null {
  const parts = token.slice(PREFIX.length).split('.');
  if (!secret || !isLiveToken(token) || parts.length !== 3) return null;
  const [userId, expiresAt, signature] = parts as [string, string, string];
  const expected = Buffer.from(sign(`${userId}.${expiresAt}`, secret));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return userId && Number(expiresAt) > now ? userId : null;
}
