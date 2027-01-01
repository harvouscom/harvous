import { describe, expect, it } from 'vitest';
import { HQ_PLACES, hqPageName, hqPlaceFor, type HqPlace } from '../hq-places';

const places: HqPlace[] = [
  { key: 'inbox', label: 'Inbox', icon: 'inbox', phone: true, pages: [
    { key: 'inbox', label: 'Waiting', to: '/admin' },
    { key: 'support', label: 'All tickets', to: '/admin/support' },
  ] },
  { key: 'churches', label: 'Churches', icon: 'church', phone: true, pages: [{ key: 'churches', label: 'Churches', to: '/admin/churches' }] },
  { key: 'people', label: 'People', icon: 'people', phone: true, pages: [
    { key: 'people', label: 'Everyone', to: '/admin/people' },
    { key: 'families', label: 'Families', to: '/admin/families' },
  ] },
];
const at = (path: string) => {
  const { place, page } = hqPlaceFor(path, places);
  return `${place.key}/${page.key}`;
};

describe('hqPlaceFor', () => {
  it('puts each address in its place, with what hangs under it', () => {
    expect(at('/admin/churches/chur_1')).toBe('churches/churches');
    expect(at('/admin/families/fam_1')).toBe('people/families');
    expect(at('/admin/support/')).toBe('inbox/support');
  });

  it('falls back to the inbox, and does not take a longer name for a page', () => {
    expect(at('/admin')).toBe('inbox/inbox');
    expect(at('/admin/peoples')).toBe('inbox/inbox');
  });
});

describe('HQ_PLACES', () => {
  it('gives every page its own address', () => {
    const all = HQ_PLACES.flatMap((p) => p.pages.map((page) => page.to));
    expect(new Set(all).size).toBe(all.length);
  });

  it('names a place by itself and its other pages by their own', () => {
    expect(hqPageName(places[2], places[2].pages[0])).toBe('People');
    expect(hqPageName(places[2], places[2].pages[1])).toBe('Families');
  });
});
