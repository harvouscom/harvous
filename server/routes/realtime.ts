/**
 * GET /api/realtime/authorize?topic=…
 *
 * Asked by the Cloudflare Worker each time a client opens a live-updates socket, with that
 * client's own session token (cloudflare/worker.ts, connectRealtime). Keeps every question about
 * who may see what in the API, next to the database.
 */
import { Hono } from 'hono';
import { getAuthenticatedAuth, requireAuth } from '../middleware/auth';
import { ADMIN_LIVE_TOPIC } from '@/lib/admin-live';
import { isHarvousAdmin } from '../utils/harvous-admin';
import { isRealtimeTopicAllowed, realtimeTopicHasPresence } from '../utils/realtime-topic';

const app = new Hono();

app.get('/api/realtime/authorize', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store');
  const { userId } = getAuthenticatedAuth(c);
  const topic = c.req.query('topic') ?? '';
  const allowed = topic === ADMIN_LIVE_TOPIC ? await isHarvousAdmin(c) : await isRealtimeTopicAllowed(userId, topic);
  if (!allowed) return c.json({ error: 'Not allowed' }, 403);
  return c.json({ userId, presence: realtimeTopicHasPresence(topic) });
});

export default app;
