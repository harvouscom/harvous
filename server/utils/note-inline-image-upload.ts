/**
 * Inline note body images — resize with sharp, upload to the `note-attachments` bucket.
 */

import { randomUUID } from 'crypto';
import { NOTE_ATTACHMENTS_PATH } from '@/utils/note-attachment-url';
import { isObjectStorageConfigured, putObject } from './object-storage';

async function loadSharp() {
  const { default: sharp } = await import('sharp');
  return sharp;
}

export const NOTE_ATTACHMENTS_BUCKET = 'note-attachments';

/** Max bytes accepted before processing (pre-sharp). */
export const NOTE_INLINE_IMAGE_MAX_RAW_BYTES = 10 * 1024 * 1024;

/** Target cap after JPEG encode (matches native NoteInlineImageSerialization). */
export const NOTE_INLINE_IMAGE_MAX_OUTPUT_BYTES = 500_000;

export const NOTE_INLINE_IMAGE_MAX_WIDTH = 400;

/** A photographed page is opened large to read it, so it keeps its words legible. */
export const NOTE_PAGE_PHOTO_MAX_WIDTH = 1600;

const JPEG_QUALITY = 82;

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

/**
 * The address saved into the note's HTML, permanently. It is on the app's own origin, so
 * the next storage move will not have to edit anyone's notes.
 */
export function publicNoteAttachmentUrl(storagePath: string): string {
  const origin = process.env.PUBLIC_APP_ORIGIN?.trim().replace(/\/+$/, '') || 'https://app.harvous.com';
  return `${origin}${NOTE_ATTACHMENTS_PATH}${storagePath}`;
}

/**
 * Downscale and JPEG-encode; iteratively lower quality if still over max output size.
 */
export async function prepareInlineNoteImageJpeg(
  input: Buffer,
  maxEdge = NOTE_INLINE_IMAGE_MAX_WIDTH,
): Promise<Buffer> {
  let quality = JPEG_QUALITY;
  let last: Buffer | null = null;

  const sharp = await loadSharp();

  for (let attempt = 0; attempt < 6; attempt++) {
    const out = await sharp(input)
      .rotate()
      .resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

    last = out;
    if (out.length <= NOTE_INLINE_IMAGE_MAX_OUTPUT_BYTES) return out;
    quality = Math.max(40, quality - 10);
  }

  if (last && last.length <= NOTE_INLINE_IMAGE_MAX_OUTPUT_BYTES) return last;
  throw new Error('Image is too large after compression');
}

export type UploadInlineNoteImageResult =
  | { ok: true; url: string; path: string }
  | { ok: false; status: 400 | 413 | 503; error: string };

export async function uploadInlineNoteImage(params: {
  userId: string;
  noteId: string;
  bytes: Buffer;
  mimeType: string;
  page?: boolean;
}): Promise<UploadInlineNoteImageResult> {
  const { userId, noteId, bytes, mimeType, page } = params;

  if (!isObjectStorageConfigured()) {
    return { ok: false, status: 503, error: 'Image storage is not configured' };
  }

  const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_MIME.has(normalizedMime)) {
    return { ok: false, status: 400, error: 'Unsupported image type' };
  }

  if (bytes.length > NOTE_INLINE_IMAGE_MAX_RAW_BYTES) {
    return { ok: false, status: 413, error: 'Image file is too large' };
  }

  let jpeg: Buffer;
  try {
    jpeg = await prepareInlineNoteImageJpeg(bytes, page ? NOTE_PAGE_PHOTO_MAX_WIDTH : undefined);
  } catch {
    return { ok: false, status: 400, error: 'Could not process image' };
  }

  const objectName = `${userId}/${noteId}/${randomUUID()}.jpg`;
  try {
    await putObject(NOTE_ATTACHMENTS_BUCKET, objectName, jpeg, { contentType: 'image/jpeg', overwrite: false });
  } catch (error) {
    console.error('[note-inline-image-upload] storage upload failed:', error instanceof Error ? error.message : error);
    return { ok: false, status: 503, error: 'Failed to upload image' };
  }

  return { ok: true, url: publicNoteAttachmentUrl(objectName), path: objectName };
}

export function isAllowedInlineImageMime(mimeType: string): boolean {
  return ALLOWED_MIME.has(mimeType.split(';')[0].trim().toLowerCase());
}
