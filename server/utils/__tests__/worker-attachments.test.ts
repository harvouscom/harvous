/** /attachments/* on the Cloudflare Worker: note images from R2, with Supabase behind it. */
import { resolve } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/* By path, so `tsc` does not follow it: the Worker is written against Cloudflare's global types,
   which would replace the DOM's for the whole project. */
const { default: worker } = (await import(resolve(process.cwd(), 'cloudflare/worker.ts'))) as {
  default: { fetch(request: Request, env: unknown): Promise<Response> };
};

const LEGACY = 'https://legacy.example/note-attachments';
const KEY = 'user_1/note_1/a.jpg';

function env(objects: Record<string, { body?: string; contentType?: string }> | null, legacy = true) {
  return {
    ASSETS: { fetch: async () => new Response('app shell') },
    API_ORIGIN: 'https://api.example',
    ...(legacy ? { LEGACY_ATTACHMENTS_ORIGIN: LEGACY } : {}),
    ...(objects && {
      ATTACHMENTS: {
        get: async (key: string) => {
          const found = objects[key];
          if (!found) return null;
          const meta = { httpEtag: '"e"', size: 3, httpMetadata: { contentType: found.contentType ?? 'image/jpeg' } };
          return found.body === undefined ? meta : { ...meta, body: new Response(found.body).body };
        },
      },
    }),
  };
}

const get = (path: string, e: ReturnType<typeof env>, init?: RequestInit) =>
  worker.fetch(new Request(`https://app.harvous.com${path}`, init), e);

function stubLegacy(status: number) {
  const fetchMock = vi.fn(async (_url: string) => new Response('old', { status, headers: { 'content-type': 'image/jpeg' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

describe('worker /attachments', () => {
  it('serves an image from R2 and lets it be cached for good', async () => {
    const legacy = stubLegacy(200);
    const res = await get(`/attachments/${KEY}`, env({ [KEY]: { body: 'new' } }));
    expect(await res.text()).toBe('new');
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(legacy).not.toHaveBeenCalled();
  });

  it('answers 304 when the browser copy is current', async () => {
    expect((await get(`/attachments/${KEY}`, env({ [KEY]: {} }))).status).toBe(304);
  });

  it('falls back to Supabase for an image not copied yet, or before the bucket is bound', async () => {
    const legacy = stubLegacy(200);
    for (const objects of [{}, null]) {
      const res = await get(`/attachments/${KEY}`, env(objects));
      expect(await res.text()).toBe('old');
    }
    expect(legacy).toHaveBeenCalledWith(`${LEGACY}/${KEY}`, { method: 'GET' });
  });

  it('answers a miss with a 404 nobody caches, never the app shell', async () => {
    stubLegacy(400);
    for (const e of [env({}), env({}, false)]) {
      const res = await get(`/attachments/${KEY}`, e);
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('stays inside the bucket and never serves a page', async () => {
    const legacy = stubLegacy(200);
    for (const path of ['/attachments/', '/attachments/a//b', '/attachments/a/%2e%2e%2fb', '/attachments/%E0%A4%A']) {
      expect((await get(path, env({}))).status, path).toBe(404);
    }
    expect(legacy).not.toHaveBeenCalled();
    const html = await get(`/attachments/${KEY}`, env({ [KEY]: { body: '<script>', contentType: 'text/html' } }));
    expect(html.headers.get('content-type')).toBe('application/octet-stream');
    expect((await get(`/attachments/${KEY}`, env({}), { method: 'POST' })).status).toBe(405);
  });
});
