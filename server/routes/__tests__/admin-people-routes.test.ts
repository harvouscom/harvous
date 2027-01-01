/** Admin › People: nobody but an admin gets in, and nothing here changes who may be emailed. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ admin: false, imports: [] as unknown[] }));
vi.mock('../../db', async () => ({ ...(await vi.importActual<object>('drizzle-orm')), ...(await vi.importActual<object>('../../db/schema')), db: {} }));
vi.mock('../../utils/harvous-admin', () => ({
  requireHarvousAdmin: async (c: { json: (body: unknown, status: number) => Response }) => (state.admin ? null : c.json({ error: 'Unauthorized' }, 401)),
}));
vi.mock('../../utils/email-contacts', async () => ({
  ...(await vi.importActual<object>('../../utils/email-contacts')),
  importFromAudienceful: async (options: unknown) => (state.imports.push(options), { ok: true }),
}));

const { default: app } = await import('../admin-people');

beforeEach(() => {
  state.admin = false;
  state.imports = [];
  vi.stubEnv('AUDIENCEFUL_API_KEY', 'key');
});

const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api/admin/people${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });

describe('admin people', () => {
  it.each([
    ['GET', ''],
    ['GET', '/export.csv'],
    ['GET', '/c1'],
    ['POST', '/import'],
    ['POST', '/c1/tags'],
    ['DELETE', '/c1/tags'],
  ])('%s /api/admin/people%s refuses anyone who isn’t an admin', async (method, path) => {
    expect((await send(method, path, method === 'GET' ? undefined : { apply: true, tag: 'x' })).status).toBe(401);
    expect(state.imports).toEqual([]);
  });

  it('only counts unless told to copy in so many words', async () => {
    state.admin = true;
    for (const body of [undefined, {}, { apply: 'true' }]) await send('POST', '/import', body);
    expect(state.imports).toEqual(Array(3).fill({ apiKey: 'key', dryRun: true }));
    await send('POST', '/import', { apply: true });
    expect(state.imports.at(-1)).toEqual({ apiKey: 'key', dryRun: false });
  });

  it('never writes a status, and never reaches for note content', () => {
    const source = readFileSync('server/routes/admin-people.ts', 'utf8');
    expect(source.match(/\.set\(\{.*?\}\)/g)).toEqual(['.set({ tags: next, updatedAt: new Date() })']);
    expect(source).not.toMatch(/\bNotes\b|SpaceNotes|ReviewItems|ReadingEvents/);
  });
});
