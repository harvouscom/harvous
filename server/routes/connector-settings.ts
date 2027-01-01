/**
 * Settings › Connector — the app-side view of the Connector.
 *
 *   GET  /api/user/connector                          URL to paste, connected apps, today's usage
 *   POST /api/user/connector/clients/:clientId/revoke Disconnect one app
 *   POST /api/user/connector/clients/:clientId/restore Allow it again
 *   POST   /api/user/connector/token                  Create a personal token (replaces any old one); shown once
 *   DELETE /api/user/connector/token                  Revoke it
 *   PUT    /api/user/connector/preferences            { allowStartNotes } — the "Let AI apps start notes" switch
 *   GET    /api/user/connector/app-icon/:app          A known app's real icon (public)
 *
 * Session-authenticated like the rest of /api/*. Kept apart from the deferred
 * `/api/connector/*` data API, which would be Bearer-key authenticated and read notes; this
 * only reads and writes the Connector's own bookkeeping.
 *
 * "Disconnect" is Harvous's own per-app block, not an OAuth revocation: Clerk exposes no API
 * to list or revoke a user's grants. A disconnected app keeps its token and is refused with a
 * readable message on every tool call (server/connector/mcp-route.ts).
 */

import { Hono } from 'hono';
import { getAuthenticatedAuth, requireAuth, requireParam } from '../middleware/auth';
import { featureRequiredBody } from '../middleware/require-feature';
import { handleAPIError } from '@/utils/error-handling';
import { rateLimit } from '@/utils/rate-limit';
import { hasConnectorAccess } from '../connector/access';
import { appIcon, isKnownApp } from '../connector/app-icons';
import { connectorResourceUrl, DAILY_CALLS } from '../connector/config';
import { provenApps } from '../connector/proven-app';
import { listConnectorClients, setClientRevoked, usageToday } from '../connector/usage';
import { createPersonalToken, getActivePersonalToken, revokePersonalToken } from '../connector/tokens';
import { getConnectorPreferences, setConnectorPreferences } from '../connector/preferences';
import { isConnectorSchemaMissing } from '../utils/pg-undefined-relation';

const route = new Hono();

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

function nextUtcMidnight(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

/** The app's own name; Settings maps it to the name people know (`displayAppName` in the SPA). */
export function connectedAppName(clientId: string, clientName: string | null | undefined): string {
  const name = clientName?.trim();
  if (name) return name;
  return clientId.startsWith('token:') ? 'Personal token' : 'Unknown app';
}

route.get('/api/user/connector/app-icon/:app', async (c) => {
  const app = requireParam(c, 'app');
  const png = isKnownApp(app) ? await appIcon(app) : null;
  if (!png) return c.json({ error: 'Not found' }, 404, { 'Cache-Control': 'public, max-age=300' });
  return c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
});

route.get('/api/user/connector', requireAuth, rateLimit('read'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    if (!(await hasConnectorAccess(userId))) return c.json(featureRequiredBody('connector'), 403);

    let clients: Awaited<ReturnType<typeof listConnectorClients>> = [];
    let today = 0;
    let token: Awaited<ReturnType<typeof getActivePersonalToken>> = null;
    const preferences = await getConnectorPreferences(userId);
    try {
      [clients, today, token] = await Promise.all([
        listConnectorClients(userId),
        usageToday(userId),
        getActivePersonalToken(userId),
      ]);
    } catch (error) {
      // Before `npm run connector:schema:apply` the page still shows the URL to connect.
      if (!isConnectorSchemaMissing(error)) throw error;
    }

    const apps = await provenApps(clients.map((client) => client.clientId));

    return c.json(
      {
        mcpUrl: connectorResourceUrl(),
        clients: clients.map((client) => ({
          clientId: client.clientId,
          name: connectedAppName(client.clientId, client.clientName),
          /** Set only when we can tell it really is that app, so its own icon can be shown. */
          app: apps.get(client.clientId) ?? null,
          firstUsedAt: client.firstUsedAt,
          lastUsedAt: client.lastUsedAt,
          disconnected: Boolean(client.revokedAt),
        })),
        usage: { today, dailyLimit: DAILY_CALLS, resetsAt: nextUtcMidnight() },
        token,
        preferences,
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/user/connector', action: 'get_connector' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

for (const [action, revoked] of [
  ['revoke', true],
  ['restore', false],
] as const) {
  route.post(`/api/user/connector/clients/:clientId/${action}`, requireAuth, rateLimit('write'), async (c) => {
    try {
      const { userId } = getAuthenticatedAuth(c);
      if (!(await hasConnectorAccess(userId))) return c.json(featureRequiredBody('connector'), 403);
      const clientId = requireParam(c, 'clientId');
      const found = await setClientRevoked(userId, clientId, revoked);
      if (!found) return c.json({ error: 'App not found' }, 404);
      return c.json({ clientId, disconnected: revoked }, 200, NO_STORE);
    } catch (error) {
      const standardError = handleAPIError(error, {
        endpoint: `/api/user/connector/clients/[clientId]/${action}`,
        action: `${action}_connector_client`,
      });
      return c.json({ error: standardError.message, code: standardError.code }, 500);
    }
  });
}

route.post('/api/user/connector/token', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    if (!(await hasConnectorAccess(userId))) return c.json(featureRequiredBody('connector'), 403);
    const created = await createPersonalToken(userId);
    return c.json(created, 201, NO_STORE);
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/user/connector/token', action: 'create_connector_token' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.delete('/api/user/connector/token', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    // No Plus check: anyone may turn off a token they made, even after Plus lapses.
    const revoked = await revokePersonalToken(userId);
    return c.json({ revoked }, 200, NO_STORE);
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/user/connector/token', action: 'revoke_connector_token' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.put('/api/user/connector/preferences', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    const body = (await c.req.json().catch(() => null)) as { allowStartNotes?: unknown } | null;
    if (typeof body?.allowStartNotes !== 'boolean') {
      return c.json({ error: 'allowStartNotes must be true or false' }, 400);
    }
    // No Plus check: anyone may turn this off, even after Plus lapses.
    const preferences = await setConnectorPreferences(userId, { allowStartNotes: body.allowStartNotes });
    return c.json({ preferences }, 200, NO_STORE);
  } catch (error) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/user/connector/preferences',
      action: 'set_connector_preferences',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

export default route;
