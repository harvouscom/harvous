import { describe, expect, it } from 'vitest';
import type { NavSpace, NavigationData } from '../../../hooks/queries/useNavigation';
import type { StudyFeedItem } from '@/utils/study-feed-items';
import { bookIn, buildNotebooks, sortByNext, spineWidth, splitByBible, splitByWeek, splitByYear, whenLabel } from '../shelf';
import { groupNews, newsTitle, questionsLeft } from '../today';

const now = new Date(2026, 11, 31, 9); // a Thursday

const space = (id: string, title: string, extra: Partial<NavSpace> = {}): NavSpace => ({
  id, title, color: 'blue', backgroundGradient: '', ownerId: 'me', memberCount: 4, type: 'shared',
  createdAt: '2026-03-01T00:00:00Z', ...extra,
});

function shelf() {
  const navigation = {
    threads: [], inboxCount: 0,
    spaces: [space('home', 'My Home', { type: 'personal' }), space('s1', 'Living by the Spirit')],
    memberOfSpaces: [
      space('s1', 'Living by the Spirit'),
      space('s2', 'Foundations', { orgId: 'org', churchName: 'New Hope' }),
      space('s3', 'Ruth together', { newNoteCount: 2, createdAt: '2025-05-01T00:00:00Z' }),
    ],
  } as NavigationData;
  const card = (spaceId: string, serviceDate: string, serviceTime: string, reference: string | null) => ({
    source: { kind: 'space' as const, spaceId, title: '', color: null },
    service: { id: spaceId, serviceDate, serviceTime, title: 't', seriesTitle: null, reference, viewerNoteId: null, starter: null },
  });
  const thread = { suggestedTitle: null, noteCount: 9, updatedAt: '2026-06-01T00:00:00Z', memberIds: [] };
  return buildNotebooks({
    navigation, now, noteCount: 40,
    plans: [{ threadId: 'p1', title: 'Twelve days in Psalms', color: null, currentNoteId: 'n1', currentNoteTitle: 'Day 3', currentIndex: 3, total: 12 }],
    folders: [{ name: 'Journal', updatedAt: '2026-05-01T00:00:00Z', pages: [{ id: 'n9', title: 'A', content: null, updatedAt: null }] }],
    threads: [
      { ...thread, id: 't1', title: 'Courage', hasCustomTitle: true },
      { ...thread, id: 't2', title: 'Guessed name', hasCustomTitle: false },
    ],
    gatherings: [card('s2', '2027-01-03', '09:30', null), card('s1', '2026-12-31', '19:00', 'Romans 8:12-17')],
  });
}

describe('the shelf', () => {
  it('reads spaces, plans and named Threads as notebooks, each once', () => {
    expect(shelf().map((n) => n.title)).toEqual([
      'Living by the Spirit', 'Foundations', 'Ruth together', '2026', 'Twelve days in Psalms', 'Courage', 'Journal',
    ]);
  });

  it('puts whatever is next first', () => {
    expect(sortByNext(shelf(), now).map((n) => n.title)).toEqual([
      'Living by the Spirit', '2026', 'Foundations', 'Ruth together', 'Twelve days in Psalms', 'Courage', 'Journal',
    ]);
  });

  it('stands notebooks in Bible order, by title or by the next passage', () => {
    const split = splitByBible(shelf());
    expect(split.old.map((n) => n.title)).toEqual(['Ruth together', 'Twelve days in Psalms']);
    expect(split.new.map((n) => n.title)).toEqual(['Living by the Spirit']);
    expect(split.none).toHaveLength(4);
  });

  it('splits the week and the years', () => {
    const week = splitByWeek(shelf(), now);
    expect(week.today.map((n) => n.id)).toEqual(['s1']);
    expect(week.later.map((d) => d.date)).toEqual(['2027-01-03']);
    expect(week.none).toHaveLength(5);
    expect(splitByYear(shelf()).map((y) => [y.year, y.items.length])).toEqual([[2026, 6], [2025, 1]]);
  });

  it('tells numbered books apart, and does not find books inside words', () => {
    expect(bookIn('1 John')).not.toBe(bookIn('John'));
    expect(bookIn('Psalm 23')).toBe(bookIn('Psalms'));
    expect(bookIn('Remarkable people')).toBeNull();
  });

  it('says when, only inside the coming week', () => {
    expect(whenLabel({ date: '2026-12-31', time: '19:00' }, now)).toBe('Tonight, 7:00 PM');
    expect(whenLabel({ date: '2027-01-03', time: '09:30' }, now)).toBe('Sunday, 9:30 AM');
    expect(whenLabel({ date: '2026-12-30', time: null }, now)).toBeNull();
    expect(whenLabel({ date: '2027-01-21', time: null }, now)).toBeNull();
  });

  it('never draws a spine thinner than the standard, or more than double', () => {
    expect([spineWidth(null, 10), spineWidth(1, 10), spineWidth(1000, 10)]).toEqual([22, 22, 44]);
  });
});

describe('the Today page', () => {
  it('names who wrote, once per notebook', () => {
    const item = (id: string, displayName: string, spaceId: string, isNewSinceVisit = true) =>
      ({ id, kind: 'space-note', noteId: id, title: null, snippet: '', at: '', actor: { displayName }, space: { id: spaceId, title: spaceId }, isNewSinceVisit }) as unknown as StudyFeedItem;
    const news = groupNews([item('1', 'James Hill', 'a'), item('2', 'Sarah', 'a'), item('3', 'James Hill', 'a'), item('4', 'Eve', 'b', false)]);
    expect(news).toHaveLength(1);
    expect(newsTitle(news[0].names)).toBe('James and Sarah wrote');
    expect(newsTitle(['James', 'Sarah', 'Eve'])).toBe('James and 2 others wrote');
  });

  it('counts questions in words', () => {
    expect([questionsLeft(1), questionsLeft(4), questionsLeft(12)]).toEqual(['One question left', 'Four questions left', '12 questions left']);
  });
});
