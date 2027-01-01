/** What the Today page says: at most four lines, and a line goes once it is done. */
import type { StudyFeedItem } from '@/utils/study-feed-items';

export const MAX_LINES = 4;

export type GroupNews = { spaceId: string; spaceTitle: string; names: string[]; noteId: string; pages: number };

/** Who wrote in your groups since you were last there, one line per notebook, newest first. */
export function groupNews(items: StudyFeedItem[]): GroupNews[] {
  const bySpace = new Map<string, GroupNews>();
  for (const item of items) {
    if (item.kind !== 'space-note' || !item.isNewSinceVisit) continue;
    const name = item.actor.displayName.trim().split(/\s+/)[0] || 'Someone';
    const news = bySpace.get(item.space.id);
    if (!news) {
      bySpace.set(item.space.id, {
        spaceId: item.space.id, spaceTitle: item.space.title, names: [name], noteId: item.noteId, pages: 1,
      });
      continue;
    }
    news.pages += 1;
    if (!news.names.includes(name)) news.names.push(name);
  }
  return [...bySpace.values()];
}

export function newsTitle(names: string[]): string {
  if (names.length === 1) return `${names[0]} wrote`;
  if (names.length === 2) return `${names[0]} and ${names[1]} wrote`;
  return `${names[0]} and ${names.length - 1} others wrote`;
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export function questionsLeft(left: number): string {
  return `${NUMBERS[left] ?? left} ${left === 1 ? 'question' : 'questions'} left`;
}
