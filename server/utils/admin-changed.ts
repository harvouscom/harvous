/**
 * Something a Harvous admin may have in front of them changed: tell every open admin page, and
 * Harvous HQ in Slack (docs/HARVOUS_HQ.md), so neither shows it as waiting after the other handled it.
 *
 * Best effort, and it says only what kind of thing changed, never what. Both read it again from the
 * admin API, and both still look on their own: HQ every 5 minutes, a page when you come back to it.
 */
import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import { ADMIN_LIVE_TOPIC, type AdminChange } from '@/lib/admin-live';
import { isHarvousAdminSecret } from './harvous-admin';
import { publishToTopics } from './realtime-publish';

const TIMEOUT_MS = 5_000;
/** HQ posts tickets and church requests. Problems it lists only when asked. */
const IN_SLACK: AdminChange[] = ['ticket', 'church'];

/** `HQ_ORIGIN` is set in fly.toml only, so a dev server or the test site never reaches the real Slack. */
async function tellHq(what: AdminChange): Promise<void> {
  const origin = process.env.HQ_ORIGIN?.trim();
  const secret = process.env.HARVOUS_ADMIN_SECRET?.trim();
  if (!origin || !secret) return;
  const at = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ what });
  try {
    const res = await fetch(`${origin}/harvous/changed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hq-Timestamp': at,
        'X-Hq-Signature': `v0=${createHmac('sha256', secret).update(`v0:${at}:${body}`).digest('hex')}`,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error('[admin-changed] HQ refused:', res.status);
  } catch (error) {
    console.error('[admin-changed] HQ not told:', error instanceof Error ? error.message : error);
  }
}

/** Call after the change is saved. HQ isn't told about what it just did itself: it has drawn that already. */
export function adminChanged(c: Context, what: AdminChange): void {
  void publishToTopics([ADMIN_LIVE_TOPIC], { type: 'admin:changed', id: what });
  if (IN_SLACK.includes(what) && !isHarvousAdminSecret(c)) void tellHq(what);
}
