import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker';

vi.mock('../realtime-room', () => ({ RealtimeRoom: class {}, REALTIME_PROTOCOL: 'p', ROOM_PRESENCE_HEADER: 'a', ROOM_USER_HEADER: 'b' }));

afterEach(() => vi.unstubAllGlobals());

describe('the Worker', () => {
  const env = (testSite: string) => ({ TEST_SITE: testSite, API_ORIGIN: 'https://api.test', ASSETS: { fetch: async () => new Response('the app') } });
  const get = (path: string, testSite = 'on') => worker.fetch(new Request(`https://next.harvous.com${path}`), env(testSite) as never);

  it('hands out nothing without a pass', async () => {
    const upstream = vi.fn(async () => new Response('api'));
    vi.stubGlobal('fetch', upstream);
    for (const path of ['/', '/assets/index.js', '/api/notes', '/shared/note/abcdefghijkl', '/attachments/a/b.jpg', '/door', '/realtime/connect?topic=x']) {
      expect((await get(path)).status, path).toBe(403);
    }
    expect(upstream).not.toHaveBeenCalled();
    expect((await get('/realtime/broadcast')).status).toBe(405);
  });

  it('serves live Harvous as before', async () => {
    expect(await (await get('/', '')).text()).toBe('the app');
  });

  it('tells a connecting app about our sign-in, not the app’s own page', async () => {
    const upstream = vi.fn(async (request: Request) => new Response(new URL(request.url).pathname));
    vi.stubGlobal('fetch', upstream);
    for (const path of ['/.well-known/oauth-authorization-server/api/auth', '/.well-known/openid-configuration/api/auth']) {
      expect(await (await get(path, '')).text()).toBe(path);
    }
    expect(await (await get('/.well-known/other', '')).text()).toBe('the app');
  });
});
