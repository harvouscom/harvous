/**
 * Where a note's inline images live, and how an old address becomes the current one.
 *
 * Images are saved into note HTML as absolute URLs. Until the move to Cloudflare R2
 * (docs/STORAGE_R2_MIGRATION.md) those URLs named Supabase's own host, so they stop working the
 * day that project closes. The object keys did not change in the move, which makes the repair a
 * prefix swap: safe to run twice, and safe on content that has nothing to repair.
 *
 * Shared by the server's one-time rewrite and by the browser, which needs it for locked notes:
 * their HTML is ciphertext at rest, so nothing on the server can reach the URL inside.
 */

import { PRODUCTION_SUPABASE_PROJECT_REF } from './supabase-project-ref';

/** Served by cloudflare/worker.ts, on the app's own origin so storage can move again freely. */
export const NOTE_ATTACHMENTS_PATH = '/attachments/';

export const LEGACY_NOTE_ATTACHMENT_PREFIX =
  `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co/storage/v1/object/public/note-attachments/`;

export const NOTE_ATTACHMENT_PREFIX = `https://app.harvous.com${NOTE_ATTACHMENTS_PATH}`;

export function rewriteLegacyNoteAttachmentUrls(content: string): string {
  return content.replaceAll(LEGACY_NOTE_ATTACHMENT_PREFIX, NOTE_ATTACHMENT_PREFIX);
}
