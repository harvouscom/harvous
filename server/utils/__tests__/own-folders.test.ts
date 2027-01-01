import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ownFolders, type FiledNote } from '../own-folders';

const note = (id: string, primary: string | null, more: string[] = [], chosen = false, at = '2026-01-01'): FiledNote => ({
  id, primaryCollection: primary, secondaryCollections: more, chosen, at,
});
const names = (notes: FiledNote[], made: string[] = []) => ownFolders(notes, made).map((f) => f.name);

describe('which folders are notebooks', () => {
  it('leaves out the ones Harvous filed by itself', () => {
    expect(names([note('a', 'Romans', ['Prayer', 'The Exodus']), note('b', 'Prayer')])).toEqual([]);
  });

  it('keeps one you named, chose or made', () => {
    expect(names([note('a', 'Romans', ['Tuesday mornings'])])).toEqual(['Tuesday mornings']);
    expect(names([note('a', 'Romans', ['Prayer'], true)])).toEqual(['Romans']);
    expect(names([note('a', 'Romans', ['Prayer'])], ['Prayer', 'Empty one'])).toEqual(['Prayer', 'Empty one']);
  });

  it('holds every page in it, newest first, and a page can be in several', () => {
    const folders = ownFolders(
      [note('old', 'Dad’s letters', [], false, '2026-01-01'), note('new', 'Journal', ["Dad's letters"], false, '2026-02-01')],
      [],
    );
    expect(folders.map((f) => [f.noteIds, f.updatedAt])).toEqual([[['new', 'old'], '2026-02-01'], [['new'], '2026-02-01']]);
  });

  it('never offers the catch-all pile as a notebook', () => {
    expect(names([note('a', 'My Pile', ['Unsorted'], true)], ['Unsorted'])).toEqual([]);
  });

  it('reads only your own notes', () => {
    const source = readFileSync(resolve(process.cwd(), 'server/routes/notebooks.ts'), 'utf8');
    expect(source.split(/\.from\(|\.update\(Notes\)/).length).toBe(source.split('serId, userId)').length);
  });
});
