/**
 * Harvous's own sign-in, over HTTP. Everything answers 404 until `BETTER_AUTH=on`.
 *
 *   POST /api/auth-move/session — swaps a live Clerk session for ours, asking the person nothing
 *   GET  /api/auth-move/live    — a two-minute token for opening a live-updates socket
 *   *    /api/auth/*            — Better Auth (codes, passkeys, passwords, sign-out)
 */
import { Hono } from 'hono';
import { getAuth } from '../middleware/auth';
import { getClientIP } from '@/utils/rate-limit';
import { isBetterAuthEnabled } from '../auth/config';
import { createLiveToken } from '../auth/live-token';

const app = new Hono();
const OFF = { error: 'Not found' } as const;

app.post('/api/auth-move/session', async (c) => {
  if (!isBetterAuthEnabled()) return c.json(OFF, 404);
  c.header('Cache-Control', 'no-store');
  const auth = getAuth(c);
  if (!auth.userId) return c.json({ error: 'Authentication required' }, 401);
  if (auth.source === 'harvous') return c.json({ success: true });
  try {
    const { authUserForClerkId } = await import('../auth/clerk-people');
    const { getBetterAuth } = await import('../auth/better-auth');
    const person = await authUserForClerkId(auth.userId);
    // No confirmed address to bring. They stay on Clerk for now and nothing breaks.
    if (!person) return c.json({ error: 'Nothing to move yet', code: 'NO_CONFIRMED_EMAIL' }, 409);
    return await getBetterAuth().api.startSessionFor({ body: { userId: person.id }, headers: c.req.raw.headers, asResponse: true });
  } catch (error) {
    // Their Clerk session still works, so this can simply be tried again next visit.
    console.error('[auth-move] failed', error instanceof Error ? error.message : error);
    return c.json({ error: 'Could not move this session yet', code: 'AUTH_MOVE_FAILED' }, 503);
  }
});

app.get('/api/auth-move/live', async (c) => {
  if (!isBetterAuthEnabled()) return c.json(OFF, 404);
  c.header('Cache-Control', 'no-store');
  const auth = getAuth(c);
  if (!auth.userId) return c.json({ error: 'Authentication required' }, 401);
  return c.json({ token: createLiveToken(auth.userId) });
});

app.all('/api/auth/*', async (c) => {
  if (!isBetterAuthEnabled()) return c.json(OFF, 404);
  const { CLIENT_IP_HEADER, handleAuthRequest } = await import('../auth/better-auth');
  const headers = new Headers(c.req.raw.headers);
  headers.delete(CLIENT_IP_HEADER);
  const ip = getClientIP(c.req.raw);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  const response = await handleAuthRequest(new Request(c.req.raw, { headers }));
  if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store');
  return response;
});

export default app;
