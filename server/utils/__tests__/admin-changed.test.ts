import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminChangeOf, type AdminChange } from '@/lib/admin-live';
import { signed } from '../../../cloudflare/hq/slack';

vi.mock('../../middleware/auth', () => ({ getAuth: () => null }));
vi.mock('../../auth/people', () => ({ ownPerson: async () => null }));
const { adminChanged } = await import('../admin-changed');

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 202 }));
const change = async (what: AdminChange, headers: Record<string, string> = {}) => {
  const app = new Hono();
  app.post('/', (c) => {
    adminChanged(c, what);
    return c.body(null, 204);
  });
  await app.request('/', { method: 'POST', headers });
  return fetchMock.mock.calls.map(([url]) => url);
};
const PAGES = 'https://live.example/realtime/broadcast';
const SLACK = 'https://hq.example/harvous/changed';

beforeEach(() => {
  vi.stubEnv('REALTIME_ORIGIN', 'https://live.example');
  vi.stubEnv('BACKUP_CRON_SECRET', 'maintenance');
  vi.stubEnv('HQ_ORIGIN', 'https://hq.example');
  vi.stubEnv('HARVOUS_ADMIN_SECRET', 'admin');
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

describe('adminChanged', () => {
  it('tells the open admin pages and Slack, in a way each accepts', async () => {
    expect(await change('ticket')).toEqual([PAGES, SLACK]);
    const live = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(live.topics).toEqual(['admin']);
    expect(adminChangeOf(live.payload)).toBe('ticket');

    const { headers, body } = fetchMock.mock.calls[1][1];
    const sent = new Headers(headers);
    const check = (secret: string) => signed(secret, sent.get('x-hq-timestamp'), sent.get('x-hq-signature'), String(body));
    expect(await check('admin')).toBe(true);
    expect(await check('other')).toBe(false);
    expect(JSON.stringify(fetchMock.mock.calls[1])).not.toContain('"admin"');
  });

  it('does not send Slack back what Slack just did', async () => {
    expect(await change('church', { Authorization: 'Bearer admin' })).toEqual([PAGES]);
  });

  it('keeps problems, which Slack does not post, to the pages', async () => {
    expect(await change('problem')).toEqual([PAGES]);
  });

  it('reaches nothing from a machine with neither address', async () => {
    vi.stubEnv('REALTIME_ORIGIN', '');
    vi.stubEnv('HQ_ORIGIN', '');
    expect(await change('ticket')).toEqual([]);
  });
});
