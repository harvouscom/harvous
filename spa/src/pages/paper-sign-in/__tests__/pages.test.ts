// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { pagesFromNotes, plainWords, whenWritten, type RecentNote } from '../pages';

const now = new Date(2027, 0, 1, 12);
const note = (over: Partial<RecentNote>): RecentNote => ({
  title: 'Hope while I wait',
  content: '<p>Paul says</p><p>we wait.</p>',
  contentEncrypted: false,
  createdAt: new Date(2026, 11, 31, 9).toISOString(),
  ...over,
});

describe('the pages behind the sheet', () => {
  it('never shows a locked note, not even its title', () => {
    const set = pagesFromNotes([note({ title: 'Secret', contentEncrypted: true }), note({})], now);
    expect(set?.pages.filter(Boolean).map((page) => page!.title)).toEqual(['Hope while I wait']);
    expect(pagesFromNotes([note({ contentEncrypted: true })], now)).toBeNull();
  });

  it('puts the newest in front and keeps to four', () => {
    const notes = [1, 2, 3, 4, 5].map((day) =>
      note({ title: `Day ${day}`, createdAt: new Date(2026, 11, day).toISOString() }),
    );
    expect(pagesFromNotes(notes, now)?.pages.map((page) => page?.title)).toEqual(['Day 5', 'Day 4', 'Day 3', 'Day 2']);
  });

  it('leaves out notes with nothing in them', () => {
    expect(pagesFromNotes([note({ title: 'Untitled Note', content: '<p></p>' })], now)).toBeNull();
  });

  it('keeps words apart when the formatting goes', () => {
    expect(plainWords('<h2>Hope</h2><p>We&nbsp;wait</p><ul><li>one</li><li>two</li></ul>')).toBe(
      'Hope We wait one two',
    );
  });

  it('says when in words', () => {
    expect(whenWritten(new Date(2027, 0, 1, 11, 30), now)).toBe('Just now');
    expect(whenWritten(new Date(2027, 0, 1, 1), now)).toBe('Today');
    expect(whenWritten(new Date(2026, 11, 31, 23), now)).toBe('Yesterday');
    expect(whenWritten(new Date(2026, 11, 28), now)).not.toContain('2026');
    expect(whenWritten(new Date(2025, 11, 28), now)).toContain('2025');
  });
});
