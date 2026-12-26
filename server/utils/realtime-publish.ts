/**
 * Publish live updates through the Cloudflare Worker (docs/REALTIME_DURABLE_OBJECTS.md).
 * Best effort, like everything about live updates: HTTP sync is authoritative.
 */
import { createHmac } from 'node:crypto';
import type { RealtimeInvalidationPayload } from '@/lib/realtime-invalidation';

/** The Worker takes at most this many topics in one request (REALTIME_MAX_TOPICS). */
const MAX_TOPICS = 500;
const TIMEOUT_MS = 5_000;

/**
 * What the Worker checks. Derived from the maintenance secret Fly and GitHub already share, so
 * there is no further secret to create and keep in step, and one-way, so the Worker never holds
 * the secret that can read people's backups. cloudflare-deploy.yml derives the same value.
 */
export function realtimeSecret(maintenanceSecret: string): string {
  return createHmac('sha256', maintenanceSecret).update('harvous-realtime').digest('hex');
}

/** `REALTIME_ORIGIN` is set in fly.toml only, so a dev server never publishes to production. */
export async function publishToTopics(topics: string[], payload: RealtimeInvalidationPayload): Promise<void> {
  const origin = process.env.REALTIME_ORIGIN?.trim();
  const secret = process.env.BACKUP_CRON_SECRET?.trim();
  if (!origin || !secret) return;

  for (let i = 0; i < topics.length; i += MAX_TOPICS) {
    try {
      const res = await fetch(`${origin}/realtime/broadcast`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${realtimeSecret(secret)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ topics: topics.slice(i, i + MAX_TOPICS), payload }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) console.error('[realtime] publish refused:', res.status, payload.type);
    } catch (err) {
      console.error('[realtime] publish failed:', err instanceof Error ? err.message : err);
    }
  }
}
