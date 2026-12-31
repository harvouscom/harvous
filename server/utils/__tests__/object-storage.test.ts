import { beforeEach, describe, expect, it, vi } from 'vitest';

const buckets = vi.hoisted(() => ({}) as Record<string, Map<string, unknown>>);

vi.mock('../r2-client', () => {
  const files = (bucket: string) => (buckets[bucket] ??= new Map());
  return {
    isR2Configured: () => true,
    r2Put: async (b: string, key: string, body: unknown) => void files(b).set(key, body),
    r2Delete: async (b: string, key: string) => void files(b).delete(key),
    r2List: async (b: string, prefix = '') =>
      [...files(b).keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: 1 })),
    r2SignedUrl: async (b: string, key: string) => `r2:${b}/${key}`,
  };
});

const storage = await import('../object-storage');

beforeEach(() => Object.keys(buckets).forEach((name) => delete buckets[name]));

describe('object storage', () => {
  it("removes a deleted account's files, and only theirs", async () => {
    for (const key of ['user_1/2026-12-01.csv', 'user_12/2026-12-01.csv']) {
      await storage.putObject('user-exports', key, Buffer.from('x'), { contentType: 'text/csv', overwrite: true });
    }
    const keys = await storage.listObjectKeys('user-exports', 'user_1');
    expect(keys).toEqual(['user_1/2026-12-01.csv']);
    await storage.removeObjects('user-exports', keys);
    expect([...buckets['harvous-user-exports'].keys()]).toEqual(['user_12/2026-12-01.csv']);
  });
});
