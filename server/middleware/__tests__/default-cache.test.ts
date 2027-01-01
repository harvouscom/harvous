import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { defaultCache } from '../default-cache';

const app = new Hono();
app.use('/api/*', defaultCache);
app.get('/api/notes', (c) => c.json({}));
app.get('/api/admin/support/tickets', (c) => c.json({}));
app.get('/api/admin/own', (c) => c.json({}, 200, { 'Cache-Control': 'private, max-age=5' }));
app.post('/api/notes', (c) => c.json({}));
const header = async (path: string, method = 'GET') => (await app.request(path, { method })).headers.get('cache-control');

describe('defaultCache', () => {
  it('lets a browser reuse most answers for a moment, and never an admin one', async () => {
    expect(await header('/api/notes')).toBe('private, max-age=30, stale-while-revalidate=60');
    expect(await header('/api/admin/support/tickets')).toBe('private, no-store');
  });
  it('leaves alone what an endpoint chose, and anything but GET', async () => {
    expect(await header('/api/admin/own')).toBe('private, max-age=5');
    expect(await header('/api/notes', 'POST')).toBeNull();
  });
});
