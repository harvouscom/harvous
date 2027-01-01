/** /realtime/* on the Cloudflare Worker: who gets a socket, and who may publish. */
import { resolve } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/* By path, for the reason given in worker-attachments.test.ts. */
const { default: worker } = (await import(resolve(process.cwd(), 'cloudflare/worker.ts'))) as {
  default: { fetch(request: Request, env: unknown): Promise<Response> };
};

interface RoomCall {
  topic: string;
  init: { method?: string; headers?: Record<string, string>; body?: string };
}

function env(secret: string | undefined = 's3cret') {
  const calls: RoomCall[] = [];
  return {
    calls,
    API_ORIGIN: 'https://api.example',
    REALTIME_SECRET: secret,
    REALTIME: {
      idFromName: (topic: string) => topic,
      get: (topic: string) => ({
        fetch: async (_url: string, init: RoomCall['init']) => {
          calls.push({ topic, init });
          return new Response(null, { status: 204 });
        },
      }),
    },
  };
}

function stubAuthorize(status: number, body: unknown = {}) {
  const mock = vi.fn(async (_url: URL, _init: { headers: Record<string, string> }) => Response.json(body, { status }));
  vi.stubGlobal('fetch', mock);
  return mock;
}
afterEach(() => vi.unstubAllGlobals());

/* A plain object, because `Request` refuses to carry an `upgrade` header here. */
const connect = (topic: string, headers: Record<string, string>, e: ReturnType<typeof env>) =>
  worker.fetch(
    {
      url: `https://app.harvous.com/realtime/connect?topic=${encodeURIComponent(topic)}`,
      method: 'GET',
      headers: new Map(Object.entries({ upgrade: 'websocket', ...headers })),
    } as unknown as Request,
    e,
  );
/* Map.get answers undefined where Headers.get answers null; the Worker treats both as missing. */

const publish = (body: unknown, e: ReturnType<typeof env>, secret = 's3cret') =>
  worker.fetch(
    new Request('https://app.harvous.com/realtime/broadcast', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    }),
    e,
  );

describe('worker /realtime/connect', () => {
  it('asks the API with the token from the subprotocol, and hands the room only the API’s answer', async () => {
    const authorize = stubAuthorize(200, { userId: 'user_1', presence: true });
    const e = env();
    await connect('note-note_1', { 'sec-websocket-protocol': 'harvous.v1, tok', 'x-harvous-room-user': 'user_2' }, e);

    const [url, init] = authorize.mock.calls[0];
    expect(String(url)).toBe('https://api.example/api/realtime/authorize?topic=note-note_1');
    expect(init.headers).toEqual({ authorization: 'Bearer tok' });
    expect(e.calls).toEqual([
      {
        topic: 'note-note_1',
        init: { headers: { upgrade: 'websocket', 'x-harvous-room-user': 'user_1', 'x-harvous-room-presence': '1' } },
      },
    ]);
  });

  it('does not count a session cookie, which any site’s page would send', async () => {
    const authorize = stubAuthorize(200, { userId: 'user_1' });
    const e = env();
    const res = await connect('sync-user_1', { cookie: '__session=tok', 'sec-websocket-protocol': 'harvous.v1' }, e);
    expect(res.status).toBe(401);
    expect(authorize).not.toHaveBeenCalled();
  });

  it.each([
    [401, 401],
    [403, 403],
    [500, 502],
  ])('opens nothing when the API answers %i', async (status, expected) => {
    stubAuthorize(status);
    const e = env();
    expect((await connect('space-space_1', { authorization: 'Bearer tok' }, e)).status).toBe(expected);
    expect(e.calls).toEqual([]);
  });
});

describe('worker /realtime/broadcast', () => {
  it('passes the payload to every topic', async () => {
    const e = env();
    const payload = { type: 'note:updated', id: 'note_1' };
    expect((await publish({ topics: ['sync-a', 'sync-b'], payload }, e)).status).toBe(200);
    expect(e.calls.map((call) => call.topic)).toEqual(['sync-a', 'sync-b']);
    expect(JSON.parse(e.calls[0].init.body ?? '')).toEqual({ event: 'invalidate', payload });
  });

  it('refuses a wrong secret, and everything when it has none', async () => {
    const e = env();
    expect((await publish({ topics: ['sync-a'], payload: {} }, e, 'guess')).status).toBe(401);
    const unset = { ...env(), REALTIME_SECRET: undefined };
    expect((await publish({ topics: ['sync-a'], payload: {} }, unset as never, 'undefined')).status).toBe(503);
    expect([...e.calls, ...unset.calls]).toEqual([]);
  });

  it.each([[null], [{ topics: 'sync-a', payload: {} }], [{ topics: [1], payload: {} }], [{ topics: ['sync-a'] }]])(
    'refuses a malformed body: %j',
    async (body) => expect((await publish(body, env())).status).toBe(400),
  );
});
