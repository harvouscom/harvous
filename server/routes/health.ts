/**
 * GET /api/health
 *
 * Lightweight health check endpoint for warming up serverless functions.
 * Default: no database. Use `?warm=db` to establish the Postgres pool (native / clients can prefetch on launch).
 * That also reports which database answered; the database move (docs/POSTGRES_EXIT.md) relies on it.
 * The status stays 200 either way, because clients that only prefetch have nothing to do about it.
 *
 * Port of: src/pages/api/health.ts
 */

import { Hono } from 'hono';
import { databaseAnswers } from '../db/client';
import { databaseProvider } from '../db/url';
import { votdTodayPublicHandler } from '../utils/votd-today-public';

const route = new Hono();

// Public VOTD metadata for native apps (same logic as featured carousel timezone rules).
route.get('/api/votd/today', votdTodayPublicHandler);

route.get('/api/health', async (c) => {
  const database =
    c.req.query('warm') === 'db'
      ? { database: databaseProvider(), databaseAnswers: await databaseAnswers() }
      : {};
  return c.json(
    { status: 'ok', timestamp: Date.now(), ...database },
    200,
    { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  );
});

export default route;
