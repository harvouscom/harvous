/** What an open notebook shows: which gathering it opens at, and the pages written in it. */
import { bookIn, daysUntil, whenLabel } from './shelf';
import { canonicalBookTitle } from '@/utils/scripture-passage-drill';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { isEncryptedNoteBlob } from '@/utils/note-lock-blob';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import { parseLocalDateInput } from '../../lib/proto-date-picker';
import { currentSermonFor, formatServiceTime, localTodayIso, type ChurchSermon } from '../../lib/church-services';

/** `/?notebook=<thread id or "year">`, a notebook of your own. A shared one is a place in the shell. */
export const NOTEBOOK_PARAM = 'notebook';

/** The notebook of your own that a page was last opened from, so the page lies on that one's cover. */
const OPENED_FROM = 'harvous-4-opened-from';
export function rememberOpenedFrom(id: string): void {
  try {
    window.sessionStorage.setItem(OPENED_FROM, id);
  } catch {
    /* the page lies on the first notebook that holds it */
  }
}
export function openedFrom(): string | null {
  try {
    return window.sessionStorage.getItem(OPENED_FROM);
  } catch {
    return null;
  }
}

export type Gathering = ChurchSermon & { lesson?: { threadId: string; noteId: string } | null };
export type Stop = { id: string; label: string; short: string };

/**
 * The switch at the top of the page. A study whose lessons have dates counts them ("Lesson 3").
 * Any other group is only known by the days it meets, so those are its stops.
 */
export function stopsFor(gatherings: Gathering[], lessonIds: string[] = []): Stop[] {
  return gatherings.map((gathering) => {
    const lesson = gathering.lesson ? lessonIds.indexOf(gathering.lesson.noteId) + 1 : 0;
    if (lesson > 0) return { id: gathering.id, label: `Lesson ${lesson}`, short: String(lesson) };
    const date = parseLocalDateInput(gathering.serviceDate);
    const label = date?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) ?? gathering.serviceDate;
    return { id: gathering.id, label, short: date ? String(date.getDate()) : label };
  });
}

/** At most this many stops on the switch, so it fits a phone. */
export const MAX_STOPS = 5;

/** The window of gatherings to offer, always holding the one the notebook opens at. */
export function openAt(gatherings: Gathering[], now: Date): { stops: Gathering[]; current: Gathering | null } {
  const current = currentSermonFor(gatherings, localTodayIso(now));
  const at = current ? gatherings.indexOf(current) : 0;
  const from = Math.max(0, Math.min(at - 1, gatherings.length - MAX_STOPS));
  return { stops: gatherings.slice(from, from + MAX_STOPS), current };
}

/** "You meet tonight at 7:00 PM", or the day it was. */
export function meetLine(gathering: Gathering, now: Date): string {
  const time = formatServiceTime(gathering.serviceTime);
  const at = time ? ` at ${time}` : '';
  const near = whenLabel({ date: gathering.serviceDate, time: gathering.serviceTime ?? null }, now);
  if (near) {
    const day = near.split(',')[0];
    return `You meet ${/^(Tonight|Today|Tomorrow)$/.test(day) ? day.toLowerCase() : day}${at}`;
  }
  const date = parseLocalDateInput(gathering.serviceDate);
  const day = date?.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) ?? '';
  return (daysUntil(gathering.serviceDate, now) ?? 0) < 0 ? `You met ${day}` : `You meet ${day}${at}`;
}

/** Where a reference begins: "Romans 8:12–17" is Romans, chapter 8, verse 12. */
export function passageStart(reference: string | null | undefined) {
  const order = bookIn(reference);
  const book = order === null ? null : canonicalBookTitle(order);
  if (!book || !reference) return null;
  const numbers = /\p{L}[^\d]*?(\d+)(?::(\d+))?/u.exec(reference);
  if (!numbers) return null;
  return { book, chapter: Number(numbers[1]), verse: numbers[2] ? Number(numbers[2]) : 1 };
}

type PageLike = { title?: string | null; content?: string | null };
export function pageTitle(note: PageLike): string {
  return (
    stripServerAutoUntitledNoteTitleForDisplay(note.title?.trim() ?? '') ||
    stripHtmlForListPreview(note.content ?? '', 48) ||
    'New note'
  );
}

/** The first lines of a page as they were written, one per paragraph, without repeating its title. */
export function pageLines(html: string | null | undefined, title: string, most = 14): string[] {
  if (!html || isEncryptedNoteBlob(html)) return [];
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  const blocks = [...body.querySelectorAll('p, h1, h2, h3, h4, li, blockquote')].filter((block) => !block.querySelector('p, li, blockquote'));
  const lines = (blocks.length ? blocks : [body]).map((block) => (block.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const said = title.replace(/…$/, '').trim();
  return (said && lines[0]?.startsWith(said) && lines[0].length <= said.length + 1 ? lines.slice(1) : lines).slice(0, most);
}

/** A Thread's own order when someone set one, otherwise as the server sent it. */
export function inOrder<T extends { id: string }>(pages: T[], order: string[] | null | undefined): T[] {
  if (!order?.length) return pages;
  const at = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...pages].sort((a, b) => at(a.id) - at(b.id));
}
