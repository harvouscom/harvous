/**
 * Nightly user-export backup storage — private `user-exports` bucket, keys `<userId>/<date>.<ext>`.
 *
 * These objects are never served to users, only written by the cron job, pruned by retention,
 * and deleted with the account.
 */

import { isObjectStorageConfigured, listObjectKeys, putObject, removeObjects } from './object-storage';

export const USER_EXPORTS_BUCKET = 'user-exports';

export function isUserExportBackupConfigured(): boolean {
  return isObjectStorageConfigured();
}

/** Write one export. Overwrites a same-day rerun rather than erroring. */
export async function putUserExport(key: string, content: string, contentType = 'text/csv'): Promise<void> {
  await putObject(USER_EXPORTS_BUCKET, key, Buffer.from(content, 'utf8'), { contentType, overwrite: true });
}

export async function listUserExportKeys(): Promise<string[]> {
  return listObjectKeys(USER_EXPORTS_BUCKET);
}

/** One account's backups, for deleting them with the account. */
export async function listUserExportKeysForUser(userId: string): Promise<string[]> {
  return listObjectKeys(USER_EXPORTS_BUCKET, userId);
}

export async function deleteUserExports(keys: string[]): Promise<void> {
  await removeObjects(USER_EXPORTS_BUCKET, keys);
}
