import { describe, expect, it } from 'vitest';
import type { NavigationData } from '../../../hooks/queries/useNavigation';
import { passageFrom } from '../WritingBar';
import { notebookOfPage } from '../shelf';

describe('notebookOfPage', () => {
  const now = new Date(2026, 11, 31);
  const space = (id: string, title: string, type: string) => ({
    id, title, type, color: 'blue', backgroundGradient: '', ownerId: 'me', memberCount: 4, createdAt: '2026-03-01T00:00:00Z',
  });
  const group = space('space_s1', 'Living by the Spirit', 'shared');
  const navigation = { threads: [], inboxCount: 0, spaces: [space('space_home', 'My Home', 'personal'), group], memberOfSpaces: [group] } as unknown as NavigationData;
  const threads = [
    { id: 't1', title: 'Courage', hasCustomTitle: true, suggestedTitle: null, noteCount: 2, updatedAt: '2026-06-01T00:00:00Z', memberIds: ['n1'] },
  ];
  const at = (noteId: string | null, spaceId: string | null) => notebookOfPage({ noteId, spaceId, navigation, threads, now }).title;

  it('is the shared one, then a named Thread, then the year', () => {
    expect(at('n1', 's1')).toBe('Living by the Spirit');
    expect(at('n1', 'space_home')).toBe('Courage');
    expect(at('n2', 'space_home')).toBe('2026');
    expect(at(null, null)).toBe('2026');
  });
});

describe('passageFrom', () => {
  it('takes a passage and nothing else', () => {
    expect(passageFrom(' Romans 8:15 ')).toBe('Romans 8:15');
    expect(passageFrom('what is an heir')).toBeNull();
  });
});
