/**
 * The rules that hold while files live in two stores at once (docs/STORAGE_R2_MIGRATION.md).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Files = Map<string, { body: Uint8Array; contentType: string }>;
const supabase = vi.hoisted(() => ({ buckets: {} as Record<string, Files> }));
const r2 = vi.hoisted(() => ({ buckets: {} as Record<string, Files>, configured: false }));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    storage: {
      from: (bucket: string) => {
        const files = (supabase.buckets[bucket] ??= new Map());
        return {
          upload: async (key: string, body: Uint8Array, o: { contentType: string }) => {
            files.set(key, { body, contentType: o.contentType });
            return { error: null };
          },
          // Not a Blob: jsdom's has no arrayBuffer().
          download: async (key: string) => ({ data: { arrayBuffer: async () => files.get(key)!.body }, error: null }),
          remove: async (keys: string[]) => {
            keys.forEach((key) => files.delete(key));
            return { error: null };
          },
          createSignedUrl: async (key: string) =>
            files.has(key)
              ? { data: { signedUrl: `supabase:${key}` }, error: null }
              : { data: null, error: { message: 'not found' } },
          // One folder at a time, subfolders without an id: what the real list() does.
          list: async (folder: string, o: { limit: number; offset: number }) => {
            const prefix = folder ? `${folder}/` : '';
            const entries = new Map<string, unknown>();
            for (const [key, file] of files) {
              if (!key.startsWith(prefix)) continue;
              const [name, ...rest] = key.slice(prefix.length).split('/');
              entries.set(
                name,
                rest.length
                  ? { name, id: null }
                  : { name, id: key, metadata: { size: file.body.length, mimetype: file.contentType } },
              );
            }
            return { data: [...entries.values()].slice(o.offset, o.offset + o.limit), error: null };
          },
        };
      },
    },
  }),
}));

vi.mock('../r2-client', () => {
  const files = (bucket: string) => (r2.buckets[bucket] ??= new Map());
  return {
    isR2Configured: () => r2.configured,
    r2Put: async (b: string, key: string, body: Uint8Array, o: { contentType: string; overwrite: boolean }) => {
      if (!o.overwrite && files(b).has(key)) throw new Error('412');
      files(b).set(key, { body, contentType: o.contentType });
    },
    r2Exists: async (b: string, key: string) => files(b).has(key),
    r2Delete: async (b: string, key: string) => void files(b).delete(key),
    r2List: async (b: string, prefix = '') =>
      [...files(b)].filter(([key]) => key.startsWith(prefix)).map(([key, f]) => ({ key, size: f.body.length })),
    r2SignedUrl: async (_b: string, key: string) => `r2:${key}`,
  };
});

const storage = await import('../object-storage');
const { copyStorageToR2 } = await import('../storage-migration');

const put = (bucket: 'library-files' | 'user-exports' | 'note-attachments', key: string, body = 'x') =>
  storage.putObject(bucket, key, Buffer.from(body), { contentType: 'text/plain', overwrite: true });

beforeEach(() => {
  supabase.buckets = {};
  r2.buckets = {};
  r2.configured = false;
  vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
});
afterEach(() => vi.unstubAllEnvs());

describe('object storage during the move', () => {
  it('stays on Supabase until R2 is configured', async () => {
    await put('library-files', 'u/i/a.pdf');
    expect(supabase.buckets['library-files'].has('u/i/a.pdf')).toBe(true);
    expect(r2.buckets).toEqual({});
  });

  it('opens a file from before the switch, before and after it is copied', async () => {
    await put('library-files', 'u/i/old.pdf');
    r2.configured = true;
    expect(await storage.signedObjectUrl('library-files', 'u/i/old.pdf', 60)).toBe('supabase:u/i/old.pdf');
    await copyStorageToR2({ apply: true });
    expect(await storage.signedObjectUrl('library-files', 'u/i/old.pdf', 60)).toBe('r2:u/i/old.pdf');
  });

  it("removes a deleted account's files from both stores, and only theirs", async () => {
    await put('user-exports', 'user_1/2026-12-01.csv');
    await put('user-exports', 'user_12/2026-12-01.csv');
    r2.configured = true;
    await put('user-exports', 'user_1/2026-12-02.csv');
    const keys = await storage.listObjectKeys('user-exports', 'user_1');
    expect(keys.sort()).toEqual(['user_1/2026-12-01.csv', 'user_1/2026-12-02.csv']);
    await storage.removeObjects('user-exports', keys);
    expect([...supabase.buckets['user-exports'].keys()]).toEqual(['user_12/2026-12-01.csv']);
    expect(r2.buckets['harvous-user-exports'].size).toBe(0);
  });
});

describe('copyStorageToR2', () => {
  const counts = async (options: { apply: boolean; limit?: number }) =>
    (await copyStorageToR2(options)).find((report) => report.bucket === 'note-attachments');

  it('reports without writing, then copies in batches until nothing is left', async () => {
    for (const n of [1, 2, 3]) await put('note-attachments', `u/n${n}/image.jpg`, `image ${n}`);
    r2.configured = true;

    expect(await counts({ apply: false })).toMatchObject({ inSupabase: 3, copied: 0, remaining: 3 });
    expect(r2.buckets['harvous-note-attachments']?.size ?? 0).toBe(0);
    expect(await counts({ apply: true, limit: 2 })).toMatchObject({ copied: 2, failed: 0, remaining: 1 });
    expect(await counts({ apply: true, limit: 2 })).toMatchObject({ alreadyInR2: 2, copied: 1, remaining: 0 });
    expect(Buffer.from(r2.buckets['harvous-note-attachments'].get('u/n3/image.jpg')!.body).toString()).toBe('image 3');
    expect(supabase.buckets['note-attachments'].size).toBe(3);
  });

  it('never puts an older backup over a newer one', async () => {
    await put('user-exports', 'u/2026-12-26.csv', 'morning');
    r2.configured = true;
    await put('user-exports', 'u/2026-12-26.csv', 'evening');
    await copyStorageToR2({ apply: true });
    expect(Buffer.from(r2.buckets['harvous-user-exports'].get('u/2026-12-26.csv')!.body).toString()).toBe('evening');
  });
});
