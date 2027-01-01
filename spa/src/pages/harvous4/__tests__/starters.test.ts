import { describe, expect, it } from 'vitest';
import { bookIn, buildNotebooks, folderId } from '../shelf';
import { findStarters, freeName, shown, STARTERS, starterOf, STUDIES } from '../starters';
import { passageStart } from '../open-notebook';
import { firstPageHtml } from '../FirstLine';

describe('notebooks that are ready to start', () => {
  it('has a passage the Bible reader can open on every page, and no page twice', () => {
    const pages = STUDIES.flatMap((starter) => starter.pages);
    for (const page of pages) expect(passageStart(page.passage), page.passage).not.toBeNull();
    expect(new Set(pages.map((page) => page.id)).size).toBe(pages.length);
    expect(new Set(STARTERS.map((starter) => starter.id)).size).toBe(STARTERS.length);
  });

  it('is found by its book, a topic or its name', () => {
    expect(findStarters('luke').map((s) => s.id)).toEqual(['lost', 'advent']);
    expect(findStarters('1 Peter').map((s) => s.id)).toContain('hope');
    expect(findStarters('zzz')).toEqual([]);
    expect(bookIn('Ruth')).not.toBeNull();
  });

  it('leaves a folder of your own with the same name alone', () => {
    expect(starterOf('Hope', [])?.id).toBe('hope');
    expect(starterOf('Hope 2', [])?.id).toBe('hope');
    expect(starterOf('Hope', [{ startedFrom: null }])).toBeUndefined();
    expect(starterOf('My evenings', [{ startedFrom: 'starter_ruth_2' }])?.id).toBe('ruth');
  });

  it('keeps its cover and counts its pages on the shelf', () => {
    const [, notebook] = buildNotebooks({
      navigation: undefined, threads: [], plans: [], gatherings: [], noteCount: 0, now: new Date(2027, 0, 1),
      folders: [{ name: 'Ruth', updatedAt: null, pages: [] }],
    });
    expect(notebook).toMatchObject({ id: folderId('Ruth'), cover: 'green', line: '0 of 4' });
  });

  it('gives a blank one a name nothing else has', () => {
    expect(freeName('New notebook', [])).toBe('New notebook');
    expect(freeName('New notebook', ['New Notebook', 'new notebook 2'])).toBe('New notebook 3');
    expect(shown('Luke 15:1-2')).toBe('Luke 15:1–2');
  });
});

it('writes the first page with what was typed as words, never as code', () => {
  expect(firstPageHtml('a <b>\n\nc', null, 'KJV')).toBe('<p>a &lt;b&gt;</p><p>c</p>');
  expect(firstPageHtml('a', 'Psalm 56:3', 'KJV')).toContain('data-scripture-reference="Psalm 56:3"');
});
