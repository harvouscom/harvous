import type { MiddlewareHandler } from 'hono';

const BRIEFLY = 'private, max-age=30, stale-while-revalidate=60';

/**
 * Default cache headers for GET responses; an endpoint overrides them by setting Cache-Control
 * itself. Reusing an answer for a few seconds avoids refetching things that rarely change.
 *
 * Never the admin's: a page reads its list again because something was just handled, there or in
 * Slack (utils/admin-changed.ts), and a reused answer would show it still waiting.
 */
export const defaultCache: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.req.method !== 'GET' || c.res.headers.has('Cache-Control')) return;
  c.res.headers.set('Cache-Control', c.req.path.startsWith('/api/admin/') ? 'private, no-store' : BRIEFLY);
};
