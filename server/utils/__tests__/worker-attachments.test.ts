/** /attachments/* on the Cloudflare Worker: note images from R2. */
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/* By path, so `tsc` does not follow it: the Worker is written against Cloudflare's global types,
   which would replace the DOM's for the whole project. */
const { default: worker } = (await import(resolve(process.cwd(), 'cloudflare/worker.ts'))) as {
  default: { fetch(request: Request, env: unknown): Promise<Response> };
};

const KEY = 'user_1/note_1/a.jpg';

function env(objects: Record<string, { body?: string; contentType?: string }> | null) {
  return {
    ASSETS: { fetch: async () => new Response('app shell') },
    API_ORIGIN: 'https://api.example',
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

describe('worker /attachments', () => {
  it('serves an image from R2 and lets it be cached for good', async () => {
    const res = await get(`/attachments/${KEY}`, env({ [KEY]: { body: 'new' } }));
    expect(await res.text()).toBe('new');
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('answers 304 when the browser copy is current', async () => {
    expect((await get(`/attachments/${KEY}`, env({ [KEY]: {} }))).status).toBe(304);
  });

  it('answers a miss with a 404 nobody caches, never the app shell', async () => {
    for (const e of [env({}), env(null)]) {
      const res = await get(`/attachments/${KEY}`, e);
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('stays inside the bucket and never serves a page', async () => {
    for (const path of ['/attachments/', '/attachments/a//b', '/attachments/a/%2e%2e%2fb', '/attachments/%E0%A4%A']) {
      expect((await get(path, env({}))).status, path).toBe(404);
    }
    const html = await get(`/attachments/${KEY}`, env({ [KEY]: { body: '<script>', contentType: 'text/html' } }));
    expect(html.headers.get('content-type')).toBe('application/octet-stream');
    expect((await get(`/attachments/${KEY}`, env({}), { method: 'POST' })).status).toBe(405);
  });
});
