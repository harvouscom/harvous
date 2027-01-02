/** What you marked, by the book it is in. Marks on your own notes come last. */
import type { PrototypeHighlightStudyThreadRow } from '../../hooks/queries/usePrototypeSpaceStudyThreadHighlights';
import { isStudyHighlightAccentKey } from '@/utils/study-highlight-accents';
import { passageStart } from './open-notebook';
import { pageDate } from './page-foot';

export type KeptMark = { id: string; words: string; reference: string | null; from: string | null; noteId: string | null; accent: string };
export type KeptBook = { title: string; marks: KeptMark[] };

const YOUR_NOTES = 'In your notes';
const text = (value: string | null | undefined) => value?.trim() || null;

export function byBook(rows: PrototypeHighlightStudyThreadRow[], order: string[]): KeptBook[] {
  const books = new Map<string, { mark: KeptMark; chapter: number; verse: number }[]>();
  for (const row of rows) {
    const words = text(row.scripturePassageExcerpt) ?? text(row.anchorTextSnapshot) ?? text(row.sourceSnippet) ?? text(row.focusTitle);
    if (!words) continue;
    const reference = text(row.scriptureReference);
    const start = passageStart(reference);
    const title = start?.book ?? YOUR_NOTES;
    const list = books.get(title) ?? [];
    list.push({
      chapter: start?.chapter ?? 0,
      verse: Number(/:(\d+)/.exec(reference ?? '')?.[1] ?? 0),
      mark: { id: row.id, words, reference: start ? reference : null, from: text(row.parentNoteTitle), noteId: row.parentNoteId ?? null, accent: isStudyHighlightAccentKey(row.highlightAccentRaw) ? row.highlightAccentRaw : 'neutral' },
    });
    books.set(title, list);
  }
  const place = (title: string) => (order.indexOf(title) + order.length + 1) % (order.length + 1);
  return [...books]
    .sort(([a], [b]) => place(a) - place(b))
    .map(([title, list]) => ({ title, marks: list.sort((a, b) => a.chapter - b.chapter || a.verse - b.verse).map((row) => row.mark) }));
}

export const formatNoteDate = (value: string | Date | null | undefined, now: Date) => (value ? pageDate(value, now) : '');
