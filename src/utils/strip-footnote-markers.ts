/**
 * Footnote markers left in a translation's text: "through him [4] who strengthens me".
 *
 * The CSB was imported before the download script learned to drop them (`stripHtml` in
 * `server/data/bibles/_download_bolls.mjs`), so its verses carried the number of each footnote
 * with none of the footnotes: 7,491 markers in 6,322 verses. A reader saw "[4]" in the middle of
 * a sentence and had nothing to look up.
 *
 * The corpus is corrected at the source (`CSB.json`, and `clean-csb-footnote-markers.sql` for the
 * rows already in Postgres). This is what makes that correction safe to ship in either order:
 * every place that hands verse text to a reader passes it through here, so a database that has
 * not been corrected yet, or a copy restored from before it was, still reads clean. On clean text
 * it is one `includes` and no work.
 *
 * Only for the translations named below. The AMP and NASB use square brackets for words the
 * translators supplied ("[the]"), and a future text may use a bracketed number on purpose.
 */

const FOOTNOTE_MARKER_TRANSLATIONS: ReadonlySet<string> = new Set(['CSB']);

/** One marker: "[4]", "[12]", and the lettered "[4a]" that opens 1 Chronicles 15:4. */
const MARKER = /\[\d+[a-z]?\]/;
/** A run of markers with the spaces around them, so "a [1] [2] b" is rejoined once. */
const MARKER_RUN = /\s*(?:\[\d+[a-z]?\]\s*)+/g;

/** Nothing goes before these: "two quarts. [9])" is "two quarts.)", not "two quarts. )". */
const CLOSERS = new Set([')', ']', '}', ',', ';', ':', '.', '!', '?', '\u201d', '\u2019']);
/** Nothing goes after these. */
const OPENERS = new Set(['(', '[', '{', '\u201c', '\u2018']);

export function translationHasFootnoteMarkers(translation: string | null | undefined): boolean {
  return translation != null && FOOTNOTE_MARKER_TRANSLATIONS.has(translation.trim().toUpperCase());
}

export function hasFootnoteMarkers(text: string): boolean {
  return text.includes('[') && MARKER.test(text);
}

/**
 * Remove every marker and leave the sentence spaced as if it had never been there.
 *
 * A marker usually sits between two spaces ("him [4] who"), but not always: it can end the verse,
 * open it, touch the next word ("Izri, [4]his sons"), or sit inside a closing bracket. Each run is
 * replaced by one space, or by nothing where a space would be wrong.
 *
 * Works on rendered verse HTML as well as plain text: a marker before a closing tag leaves no
 * space behind it.
 */
export function stripFootnoteMarkers(text: string): string {
  if (!hasFootnoteMarkers(text)) return text;
  return text.replace(MARKER_RUN, (run, offset: number) => {
    const before = offset > 0 ? text[offset - 1] : '';
    const rest = text.slice(offset + run.length, offset + run.length + 2);
    const after = rest.slice(0, 1);
    if (before === '' || after === '') return '';
    if (OPENERS.has(before) || CLOSERS.has(after) || rest === '</') return '';
    return ' ';
  });
}

/** Verse text as a reader should see it, for the translations that carry markers. */
export function cleanVerseText(text: string, translation: string | null | undefined): string {
  return translationHasFootnoteMarkers(translation) ? stripFootnoteMarkers(text) : text;
}
