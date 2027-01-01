import { describe, expect, it } from 'vitest';
import { passageAt, readPassage } from '../facing';
import { namesLine, pagesForGathering } from '../gathering-pages';

describe('readPassage', () => {
  it('reads verses, one verse and a whole chapter', () => {
    expect(readPassage('Romans 8:15-17')).toMatchObject({ book: 'Romans', chapter: 8, from: 15, to: 17 });
    expect(readPassage('Romans 8:15')).toMatchObject({ from: 15, to: 15 });
    expect(readPassage('Romans 8')).toMatchObject({ chapter: 8, from: 1, to: 3 });
    expect(readPassage(null)).toBeNull();
  });
});

describe('passageAt', () => {
  const page = document.createElement('div');
  const pill = (reference: string) => `<span data-scripture-reference="${reference}">${reference}</span>`;
  page.innerHTML = `<p>${pill('Romans 8:15')}</p><p id="between">Mine</p><p>${pill('John 3:16')}</p>`;
  it('follows the line you are on, then the nearest passage above it', () => {
    expect(passageAt(page, page.querySelector('#between')!.firstChild).reference).toBe('Romans 8:15');
    expect(passageAt(page, page.lastElementChild!).reference).toBe('John 3:16');
  });
  it('opens at the first passage before you click anywhere', () => {
    expect(passageAt(page, null).reference).toBe('Romans 8:15');
  });
});

describe('pages for a gathering', () => {
  const meeting = (serviceDate: string) => ({ serviceDate }) as never;
  const page = (id: string, createdAt: string) => ({ id, createdAt }) as never;
  const all = [meeting('2026-12-24'), meeting('2026-12-31')];
  const notes = [page('last', '2026-12-24T19:00:00'), page('this', '2026-12-30T12:00:00'), page('next', '2027-01-04T12:00:00')];
  it('takes what was started since the last one', () => {
    expect(pagesForGathering(notes, all[1], all).map((n) => n.id)).toEqual(['this']);
    expect(pagesForGathering(notes, null, all)).toEqual([]);
  });
  it('names who has written', () => {
    expect(namesLine(['Sarah Lee'])).toBe('Sarah has written');
    expect(namesLine(['Sarah', 'James'])).toBe('Sarah and James have written');
    expect(namesLine(['Sarah', 'James', 'Emma', 'Lee'])).toBe('Sarah, James and 2 more have written');
  });
});
