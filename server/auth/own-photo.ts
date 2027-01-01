/**
 * Profile photos for accounts on Harvous's own sign-in. Kept with the inline note images, which
 * cloudflare/worker.ts already serves to anyone with the address: people in a shared space and
 * readers of a shared note see each other's photos, some of them signed out.
 *
 * The name is random and says nothing about whose it is. A new photo gets a new name, so a cached
 * copy is never out of date.
 */
import { randomUUID } from 'crypto';
import { db, eq, AuthUsers, UserMetadata } from '../db';
import { NOTE_ATTACHMENTS_PATH } from '@/utils/note-attachment-url';
import { publicNoteAttachmentUrl } from '../utils/note-inline-image-upload';
import { isObjectStorageConfigured, putObject, removeObjects } from '../utils/object-storage';
import { findAuthUserById } from './clerk-people';

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const BUCKET = 'note-attachments';
const FOLDER = 'profile-photos';
const SIDE = 512;

/** The file behind a photo we keep. Null for one still on Clerk's servers, which isn't ours to delete. */
export function photoKey(url: string | null | undefined): string | null {
  return url?.match(new RegExp(`${NOTE_ATTACHMENTS_PATH}(${FOLDER}/[0-9a-f-]{36}\\.jpg)$`))?.[1] ?? null;
}

/** A square, the right way up, without the place and time a phone writes into its pictures. */
export async function squarePhoto(bytes: Buffer): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  return sharp(bytes)
    .rotate()
    .resize({ width: SIDE, height: SIDE, fit: 'cover' })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** Nobody is kept waiting for, or told about, an old file that wouldn't go. */
export async function forgetPhoto(url: string | null | undefined): Promise<void> {
  const key = photoKey(url);
  if (!key || !isObjectStorageConfigured()) return;
  await removeObjects(BUCKET, [key]).catch((error) => {
    console.error('[own-photo] old file left behind', key, error instanceof Error ? error.message : error);
  });
}

/** The profile keeps a copy of the address, and that copy is what everyone else sees. */
async function usePhoto(userId: string, image: string | null): Promise<void> {
  const before = (await findAuthUserById(userId))?.image;
  await db.transaction(async (tx) => {
    await tx.update(AuthUsers).set({ image, updatedAt: new Date() }).where(eq(AuthUsers.id, userId));
    await tx.update(UserMetadata).set({ profileImageUrl: image }).where(eq(UserMetadata.userId, userId));
  });
  await forgetPhoto(before);
}

export type PhotoAnswer = 'ok' | 'not-a-picture' | 'not-stored';

export async function savePhoto(userId: string, bytes: Buffer): Promise<PhotoAnswer> {
  if (!isObjectStorageConfigured()) return 'not-stored';
  let photo: Buffer;
  try {
    photo = await squarePhoto(bytes);
  } catch {
    return 'not-a-picture';
  }
  const key = `${FOLDER}/${randomUUID()}.jpg`;
  const url = publicNoteAttachmentUrl(key);
  try {
    await putObject(BUCKET, key, photo, { contentType: 'image/jpeg', overwrite: false });
  } catch (error) {
    console.error('[own-photo] not stored', error instanceof Error ? error.message : error);
    return 'not-stored';
  }
  try {
    await usePhoto(userId, url);
  } catch (error) {
    await forgetPhoto(url);
    throw error;
  }
  return 'ok';
}

export const removePhoto = (userId: string): Promise<void> => usePhoto(userId, null);
