import { describe, expect, it } from 'vitest';
import { describeLeafDownload } from '../leaf-summary';

const nothing = { noVerse: 0, locked: 0, verseOnly: 0, highlights: 0, duplicates: 0, tags: 0 };

describe('describeLeafDownload', () => {
  it('says what was left out, and only that', () => {
    expect(
      describeLeafDownload('n.leaf', { notes: 12, highlights: 1, leftOut: { ...nothing, noVerse: 3, locked: 1, duplicates: 2, tags: 1 } }),
    ).toBe('Downloaded 12 notes and 1 verse highlight (n.leaf). Left out: 3 notes with no verse, 1 locked note, 2 repeated notes, 1 tag the format has no letters for.');
    expect(describeLeafDownload('n.leaf', { notes: 1, highlights: 0, leftOut: nothing })).toBe(
      'Downloaded 1 note and 0 verse highlights (n.leaf).',
    );
  });

  it('still warns when the counts did not arrive', () => {
    expect(describeLeafDownload('n.leaf', null)).toContain('left out');
  });
});
