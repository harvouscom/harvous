import { describe, expect, it } from 'vitest';
import { byTitle, findNotebooks, holdsWords, oncePerPage } from '../search';
import type { Notebook } from '../shelf';

const book = (title: string, who: Notebook['who'] = { kind: 'you', label: 'Only you' }) => ({ id: title, title, who }) as Notebook;

describe('search', () => {
  it('wants every word, in any order, and half a word is enough', () => {
    expect(holdsWords('spirit abid', 'Abide in the Spirit')).toBe(true);
    expect(holdsWords('spirit law', 'Abide in the Spirit')).toBe(false);
    expect(holdsWords('  ', 'Anything')).toBe(false);
  });

  it('puts titles that start with it first and keeps the order otherwise', () => {
    const titles = ['A prayer', 'Notes', 'Prayer', 'My prayers'];
    expect(byTitle(titles, 'prayer', (t) => t)).toEqual(['Prayer', 'A prayer', 'My prayers', 'Notes']);
  });

  it('finds a notebook by its name or its church, never by "Only you"', () => {
    const all = [book('Romans'), book('Foundations', { kind: 'church', label: 'New Hope' })];
    expect(findNotebooks(all, 'hope').map((n) => n.title)).toEqual(['Foundations']);
    expect(findNotebooks(all, 'only')).toEqual([]);
  });

  it('lists a page once, however its id is written', () => {
    expect(oncePerPage([{ id: 'note_1' }], [{ id: '1' }, { id: 'note_2' }]).map((n) => n.id)).toEqual(['note_1', 'note_2']);
  });
});
