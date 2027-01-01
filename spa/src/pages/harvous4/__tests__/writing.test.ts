import { describe, expect, it } from 'vitest';
import type { NavigationData } from '../../../hooks/queries/useNavigation';
import { passageFrom } from '../WritingBar';
import { putIn, takeOut } from '../filing';
import { folderId, notebooksOfPage } from '../shelf';

describe('notebooksOfPage', () => {
  const now = new Date(2026, 11, 31);
  const space = (id: string, title: string, type: string) => ({
    id, title, type, color: 'blue', backgroundGradient: '', ownerId: 'me', memberCount: 4, createdAt: '2026-03-01T00:00:00Z',
  });
  const group = space('space_s1', 'Living by the Spirit', 'shared');
  const navigation = { threads: [], inboxCount: 0, spaces: [space('space_home', 'My Home', 'personal'), group], memberOfSpaces: [group] } as unknown as NavigationData;
  const threads = [
    { id: 't1', title: 'Courage', hasCustomTitle: true, suggestedTitle: null, noteCount: 2, updatedAt: '2026-06-01T00:00:00Z', memberIds: ['n1'] },
  ];
  const page = { id: 'n1', title: 'A', content: null, updatedAt: null };
  const folders = ['Journal', 'Prayer'].map((name) => ({ name, updatedAt: null, pages: [page] }));
  const on = (noteId: string | null, spaceId: string | null, openedFrom: string | null = null) =>
    notebooksOfPage({ noteId, spaceId, navigation, threads, folders, openedFrom, now });
  const at = (...args: Parameters<typeof on>) => on(...args).cover.title;

  it('is the shared one, then a named Thread, then the year', () => {
    expect(at('n1', 's1')).toBe('Living by the Spirit');
    expect(at('n1', 'space_home')).toBe('Courage');
    expect(at('n2', 'space_home')).toBe('2026');
    expect(at(null, null)).toBe('2026');
  });

  it('lies on the one you opened it from, and names the others', () => {
    const { cover, others } = on('n1', 'space_home', folderId('Prayer'));
    expect([cover.title, others.map((n) => n.title)]).toEqual(['Prayer', ['Courage', 'Journal']]);
    expect(at('n1', 's1', folderId('Prayer'))).toBe('Living by the Spirit');
    expect(at('n2', 'space_home', folderId('Prayer'))).toBe('2026');
    expect(folderId('Dad’s letters')).toBe(folderId("dad's  letters"));
  });
});

describe('filing a page', () => {
  const guessed = { primaryCollection: 'Romans', secondaryCollections: ['Grace'] };

  it('puts your notebook ahead of the guess, and a second one beside it', () => {
    const first = putIn(guessed, 'Journal')!;
    expect(first).toEqual({ primaryCollection: 'Journal', secondaryCollections: ['Romans', 'Grace'], collectionUserOverride: true });
    expect(putIn(first, 'Prayer')).toMatchObject({ primaryCollection: 'Journal', secondaryCollections: ['Romans', 'Grace', 'Prayer'] });
    expect(putIn(first, 'journal')).toBeNull();
  });

  it('chooses the guess itself when that is the one picked', () => {
    expect(putIn(guessed, 'Romans')).toEqual({ ...guessed, collectionUserOverride: true });
  });

  it('takes it out of one and leaves the rest, and it stays out', () => {
    const both = { primaryCollection: 'Journal', secondaryCollections: ['Prayer'], collectionUserOverride: true };
    expect(takeOut(both, 'Journal')).toEqual({ primaryCollection: null, secondaryCollections: ['Prayer'], collectionUserOverride: true });
    expect(takeOut({ ...both, secondaryCollections: [] }, 'Journal')).toMatchObject({ primaryCollection: null, collectionUserOverride: true });
    expect(takeOut(both, 'Nope')).toBeNull();
  });
});

describe('passageFrom', () => {
  it('takes a passage and nothing else', () => {
    expect(passageFrom(' Romans 8:15 ')).toBe('Romans 8:15');
    expect(passageFrom('what is an heir')).toBeNull();
  });
});
