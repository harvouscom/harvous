/**
 * Which edit of the Bible text the server is serving.
 *
 * Scripture is cached as if it never changes — offline packs in IndexedDB are read before the
 * network, and the chapter and book endpoints are `immutable` for a day — so a correction to
 * `BibleVerses` reaches nobody who already has the old copy. Bump this when the text itself
 * changes and every one of those copies is treated as missing:
 *
 *   - `/api/scripture/book` stamps it into each pack's `version`, and `bible-pack-store` ignores
 *     books stored under an older one, so the reader refetches and the warm-up re-downloads.
 *   - the client adds it to the chapter and book URLs, so a browser or CDN copy cached under the
 *     old text is never asked for again.
 *
 * History:
 *   1  as first seeded
 *   2  Oct 2026 — spaces restored where poetry line breaks were stripped ("releasedand")
 *
 * A correction to one translation goes in `TRANSLATION_TEXT_REVISIONS` instead, so only its
 * readers download their books again:
 *
 *   CSB 3  Jan 2027 — footnote numbers removed ("through him [4] who strengthens me")
 */
export const BIBLE_TEXT_REVISION = 2;

/** Translations corrected on their own since the last revision everyone shares. */
const TRANSLATION_TEXT_REVISIONS: Readonly<Record<string, number>> = {
  CSB: 3,
};

/** The revision of one translation's text: its own if it has one, the shared one otherwise. */
export function bibleTextRevision(translation: string): number {
  return TRANSLATION_TEXT_REVISIONS[translation.trim().toUpperCase()] ?? BIBLE_TEXT_REVISION;
}

/** Pack `version` suffix for a translation's current revision: `NLT:31064:r2`. */
export function bibleTextRevisionTag(translation: string): string {
  return `r${bibleTextRevision(translation)}`;
}

/** A pack `version` is `<translation>:<verses>:r<revision>`; anything else is not current. */
export function isCurrentBibleTextVersion(version: string | undefined): boolean {
  if (typeof version !== 'string') return false;
  const match = /^([^:]+):.*:r(\d+)$/.exec(version);
  return match != null && Number(match[2]) === bibleTextRevision(match[1]);
}

/** `/api/scripture/book` for one book, keyed to the current revision so no cached copy answers it. */
export function scriptureBookUrl(book: string, translation: string): string {
  const params = new URLSearchParams({ book, translation, rev: String(bibleTextRevision(translation)) });
  return `/api/scripture/book?${params.toString()}`;
}
