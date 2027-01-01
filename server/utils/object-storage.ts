/**
 * File storage for the API: private Cloudflare R2 buckets (docs/STORAGE_R2_MIGRATION.md).
 *
 * With no `R2_*` settings, as on most development machines, uploads are refused and the rest of
 * the app works.
 */

import { isTestSite } from '../test-site';
import { isR2Configured, r2Delete, r2List, r2Put, r2SignedUrl } from './r2-client';

export type StorageBucket = 'note-attachments' | 'library-files' | 'user-exports';

/** Prefixed because the Cloudflare account holds other projects' buckets too. */
export function r2BucketName(bucket: StorageBucket): string {
  // The test site keeps its own, so deleting something there can't delete the live file.
  return isTestSite() ? `harvous-test-${bucket}` : `harvous-${bucket}`;
}

const DELETE_CONCURRENCY = 8;

export function isObjectStorageConfigured(): boolean {
  return isR2Configured();
}

export async function putObject(
  bucket: StorageBucket,
  key: string,
  body: Buffer,
  options: { contentType: string; overwrite: boolean },
): Promise<void> {
  await r2Put(r2BucketName(bucket), key, body, options);
}

/** Keys under a folder, at any depth. */
export async function listObjectKeys(bucket: StorageBucket, folder = ''): Promise<string[]> {
  // The slash keeps `user_1` from matching `user_12`.
  const objects = await r2List(r2BucketName(bucket), folder ? `${folder}/` : '');
  return objects.map((object) => object.key);
}

export async function removeObjects(bucket: StorageBucket, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
    await Promise.all(keys.slice(i, i + DELETE_CONCURRENCY).map((key) => r2Delete(r2BucketName(bucket), key)));
  }
}

/** Short-lived download link. */
export async function signedObjectUrl(bucket: StorageBucket, key: string, ttlSeconds: number): Promise<string> {
  return r2SignedUrl(r2BucketName(bucket), key, ttlSeconds);
}
