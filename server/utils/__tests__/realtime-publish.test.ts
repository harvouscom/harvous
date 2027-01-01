import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publishToTopics, realtimeSecret } from '../realtime-publish';

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 200 }));

beforeEach(() => {
  vi.stubEnv('REALTIME_ORIGIN', 'https://worker.example');
  vi.stubEnv('BACKUP_CRON_SECRET', 'maintenance');
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

describe('publishToTopics', () => {
  it('sends the derived secret, never the original', async () => {
    await publishToTopics(['sync-a'], { type: 'sync:batch' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://worker.example/realtime/broadcast');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${realtimeSecret('maintenance')}`);
    expect(JSON.stringify(init)).not.toContain('maintenance');
  });

  it('matches the value cloudflare-deploy.yml gives the Worker', () => {
    // node -e 'crypto.createHmac("sha256", "maintenance").update("harvous-realtime").digest("hex")'
    expect(realtimeSecret('maintenance')).toBe('12df3034a7386f335074306a6ba0b029c13553d3c07f78f063305020d7ea53de');
  });

  it('splits a long list, and a failure neither throws nor stops the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error('down'));
    await publishToTopics(Array.from({ length: 501 }, (_, i) => `sync-${i}`), { type: 'sync:batch' });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).topics.length)).toEqual([500, 1]);
  });

  it('does nothing on a machine that has no Worker to publish to', async () => {
    vi.stubEnv('REALTIME_ORIGIN', '');
    await publishToTopics(['sync-a'], { type: 'sync:batch' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
