import { describe, expect, it } from 'vitest';
import {
  LEGACY_NOTE_ATTACHMENT_PREFIX,
  NOTE_ATTACHMENT_PREFIX,
  rewriteLegacyNoteAttachmentUrls,
} from '../note-attachment-url';
import { decryptContent, encryptContent } from '../note-encryption';

const html = (prefix: string) => `<p>Before</p><img src="${prefix}u/n/x.jpg"><img src="${prefix}u/n/y.jpg"><p>John 3:16</p>`;

describe('rewriteLegacyNoteAttachmentUrls', () => {
  it('moves every image, and is safe to run again', () => {
    const once = rewriteLegacyNoteAttachmentUrls(html(LEGACY_NOTE_ATTACHMENT_PREFIX));
    expect(once).toBe(html(NOTE_ATTACHMENT_PREFIX));
    expect(rewriteLegacyNoteAttachmentUrls(once)).toBe(once);
  });

  it("leaves another project's storage alone", () => {
    const other = html('https://example.supabase.co/storage/v1/object/public/note-attachments/');
    expect(rewriteLegacyNoteAttachmentUrls(other)).toBe(other);
  });

  it('reaches images inside a locked note, which the server cannot', async () => {
    const locked = await encryptContent(html(LEGACY_NOTE_ATTACHMENT_PREFIX), '1234');
    expect(await decryptContent(locked, '1234')).toBe(html(NOTE_ATTACHMENT_PREFIX));
  });
});
