/**
 * File storage for the API, during the move from Supabase Storage to Cloudflare R2
 * (docs/STORAGE_R2_MIGRATION.md).
 *
 * Setting the three `R2_*` variables is the switch. Before that, everything here is Supabase as
 * it always was. After it, everything here is R2 only.
 *
 * Until 2026-12-31 a delete also had to reach Supabase, which went read-only with its database three
 * days before: the nightly backup failed on it, and with Supabase closed no backup could have been
 * deleted at all. Every file is in R2, and Supabase's copies go when that account closes.
 *
 * Once it has, the Supabase half of this file goes too.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isR2Configured, r2Delete, r2List, r2Put, r2SignedUrl } from './r2-client';

export type StorageBucket = 'note-attachments' | 'library-files' | 'user-exports';

export const STORAGE_BUCKETS: readonly StorageBucket[] = ['note-attachments', 'library-files', 'user-exports'];

/** Prefixed because the Cloudflare account holds other projects' buckets too. */
export function r2BucketName(bucket: StorageBucket): string {
  return `harvous-${bucket}`;
}

/** Supabase list() returns at most this many entries at a time. */
const LIST_PAGE_SIZE = 1000;
const DELETE_CONCURRENCY = 8;

let supabaseClient: SupabaseClient | null = null;

export function supabaseStorage(): SupabaseClient['storage'] | null {
  if (!supabaseClient) {
    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !key) return null;
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient.storage;
}

export function isObjectStorageConfigured(): boolean {
  return isR2Configured() || Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

function requireSupabaseStorage(): SupabaseClient['storage'] {
  const storage = supabaseStorage();
  if (!storage) throw new Error('File storage is not configured');
  return storage;
}

export async function putObject(
  bucket: StorageBucket,
  key: string,
  body: Buffer,
  options: { contentType: string; overwrite: boolean },
): Promise<void> {
  if (isR2Configured()) {
    await r2Put(r2BucketName(bucket), key, body, options);
    return;
  }
  const { error } = await requireSupabaseStorage()
    .from(bucket)
    .upload(key, body, { contentType: options.contentType, upsert: options.overwrite });
  if (error) throw new Error(`upload failed: ${error.message}`);
}

/**
 * Every object under a folder, at any depth. Supabase's list() covers one folder at a time and
 * reports subfolders as entries with no id, hence the walk.
 */
export async function listSupabaseObjects(
  bucket: StorageBucket,
  folder = '',
): Promise<Array<{ key: string; size: number; contentType: string }>> {
  const store = requireSupabaseStorage().from(bucket);
  const objects: Array<{ key: string; size: number; contentType: string }> = [];
  const pending = [folder];

  while (pending.length > 0) {
    const current = pending.pop() as string;
    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      const { data, error } = await store.list(current, {
        limit: LIST_PAGE_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw new Error(`list ${bucket}/${current} failed: ${error.message}`);
      for (const entry of data ?? []) {
        const key = current ? `${current}/${entry.name}` : entry.name;
        if (!entry.id) {
          pending.push(key);
          continue;
        }
        objects.push({
          key,
          size: Number(entry.metadata?.size ?? 0),
          contentType: String(entry.metadata?.mimetype ?? 'application/octet-stream'),
        });
      }
      if ((data?.length ?? 0) < LIST_PAGE_SIZE) break;
    }
  }
  return objects;
}

/** Keys under a folder. */
export async function listObjectKeys(bucket: StorageBucket, folder = ''): Promise<string[]> {
  const objects = isR2Configured()
    ? await r2List(r2BucketName(bucket), folder ? `${folder}/` : '')
    : await listSupabaseObjects(bucket, folder);
  return objects.map((object) => object.key);
}

export async function removeObjects(bucket: StorageBucket, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  if (isR2Configured()) {
    for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
      await Promise.all(keys.slice(i, i + DELETE_CONCURRENCY).map((key) => r2Delete(r2BucketName(bucket), key)));
    }
    return;
  }
  const { error } = await requireSupabaseStorage().from(bucket).remove(keys);
  if (error) throw new Error(`delete failed: ${error.message}`);
}

/** Short-lived download link. */
export async function signedObjectUrl(bucket: StorageBucket, key: string, ttlSeconds: number): Promise<string> {
  if (isR2Configured()) return r2SignedUrl(r2BucketName(bucket), key, ttlSeconds);
  const { data, error } = await requireSupabaseStorage().from(bucket).createSignedUrl(key, ttlSeconds);
  if (error || !data?.signedUrl) throw new Error(`sign failed: ${error?.message ?? 'no url returned'}`);
  return data.signedUrl;
}
