import { describe, expect, it } from 'vitest';
import { whatYouMarked, type VerseMarks } from '../chapter';
import { bookSearched } from '../nothing-found';

const note = (noteId: string) => ({ noteId }) as VerseMarks['notes'][number];

describe('a passage pressed on a page', () => {
  it('counts a note once, however many of the verses it covers', () => {
    const marks = new Map<number, VerseMarks>([
      [15, { accent: 'blue', excerpts: [], notes: [note('a'), note('b')] }],
      [16, { accent: null, excerpts: [{ text: 'heirs', accent: 'green' }], notes: [note('a')] }],
      [20, { accent: 'pink', excerpts: [], notes: [note('c')] }],
    ]);
    expect(whatYouMarked(marks, 15, 17)).toBe('2 highlights and 2 notes');
    expect(whatYouMarked(marks, 20, 20)).toBe('1 highlight and 1 note');
    expect(whatYouMarked(marks, 1, 3)).toBeNull();
  });
});

describe('a search that finds nothing', () => {
  it('knows a book of the Bible from a word', () => {
    expect(bookSearched('habakkuk')).toBe('Habakkuk');
    expect(bookSearched(' 1 John ')).toBe('1 John');
    expect(bookSearched('kayaks')).toBeNull();
    expect(bookSearched('')).toBeNull();
  });
});
