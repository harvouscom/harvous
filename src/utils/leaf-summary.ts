/**
 * What a `.leaf` download held and what it had to leave out: shared by the server that counts it
 * and the settings page that says so. Kept apart from `server/utils/leaf-document.ts`, which
 * brings an HTML converter and a WASM engine the SPA has no use for.
 */
export interface LeafSummary {
  notes: number;
  highlights: number;
  /** What did not make it into the file. */
  leftOut: {
    /** Notes that name no passage. */
    noVerse: number;
    locked: number;
    /** Scripture notes holding only the Bible's words, none of the reader's. */
    verseOnly: number;
    /** Highlights in a locked note, or on a passage `.leaf` can't address. */
    highlights: number;
    /** Notes that were the same as another at that passage, and older copies of one plan or shared note. */
    duplicates: number;
    /** Distinct tags `.leaf` can't spell: its tags are ASCII, so 은혜 has no form there. */
    tags: number;
  };
}

/** Response header carrying a `LeafSummary` as JSON. */
export const LEAF_SUMMARY_HEADER = 'X-Harvous-Leaf-Summary';

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The line under the export list once the file is saved. */
export function describeLeafDownload(filename: string, summary: LeafSummary | null): string {
  if (!summary) return `Downloaded ${filename}. Notes with no verse and locked notes are left out.`;

  const { noVerse, locked, verseOnly, highlights, duplicates, tags } = summary.leftOut;
  const leftOut = [
    noVerse > 0 && count(noVerse, 'note with no verse', 'notes with no verse'),
    locked > 0 && count(locked, 'locked note'),
    verseOnly > 0 && count(verseOnly, 'saved verse you had not written on', 'saved verses you had not written on'),
    highlights > 0 && count(highlights, 'highlight'),
    duplicates > 0 && count(duplicates, 'repeated note'),
    tags > 0 && count(tags, 'tag the format has no letters for', 'tags the format has no letters for'),
  ].filter(Boolean);

  const held = `Downloaded ${count(summary.notes, 'note')} and ${count(summary.highlights, 'verse highlight')} (${filename}).`;
  return leftOut.length > 0 ? `${held} Left out: ${leftOut.join(', ')}.` : held;
}
