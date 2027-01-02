/** The words about a page: its date, when it was saved, and who can read it. */
import type { NoteDetail } from '../../hooks/queries/useNote';

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const day = (date: Date, now: Date, weekday = false) =>
  date.toLocaleDateString('en-US', {
    ...(weekday ? { weekday: 'long' } : {}),
    month: 'long',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
const read = (value: string | Date | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** Above the title: "Thursday, December 31", with the year once it is not this one. */
export function pageDate(value: string | Date | null | undefined, now: Date): string {
  return day(read(value) ?? now, now, true);
}

export function writtenOn(value: string | Date | null | undefined, now: Date): string {
  const date = read(value);
  return date ? `Written ${day(date, now)}` : 'Older versions';
}

export const KEPT_HERE = 'Kept here until you’re back online';

export function savedWhen(value: string | Date | null | undefined, now: Date): string {
  const date = read(value);
  if (!date) return 'Saved';
  const minutes = (now.getTime() - date.getTime()) / 60_000;
  if (minutes < 2) return 'Saved just now';
  const daysAgo = Math.round((dayOf(now) - dayOf(date)) / 86_400_000);
  if (daysAgo <= 0) return `Saved today, ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  return daysAgo === 1 ? 'Saved yesterday' : `Saved ${day(date, now)}`;
}

type Readers = Pick<NoteDetail, 'spaces' | 'isPublic'>;

export function whoCanRead(note: Readers, isOwn: boolean, authorName: string | null) {
  if (!isOwn) return { shared: true, title: `${authorName?.trim() || 'Someone else'} wrote this`, line: 'Shared with you' };
  const spaces = (note.spaces ?? []).filter((space) => (space.spaceType ?? 'shared') !== 'personal');
  const together = spaces.some((space) => space.coEditEnabled);
  const where =
    spaces.length === 1 ? `${spaces[0]!.title.trim() || 'Your group'} can read this` : `${spaces.length} groups can read this`;
  if (spaces.length) return { shared: true, title: where, line: together ? 'They can write on it too' : 'Only you can change it' };
  if (note.isPublic) return { shared: true, title: 'Anyone with the link can read this', line: 'Only you can change it' };
  return { shared: false, title: 'Only you can read this', line: 'Share it from the menu on the cover' };
}

/** A page that is not saved yet goes by where it is about to be saved. */
export function whoReads(
  note: Readers, isDraft: boolean, isOwn: boolean, authorName: string | null,
  destination: { label: string | null; isHome: boolean } | null,
) {
  return isDraft && destination && !destination.isHome
    ? { shared: true, title: `${destination.label || 'Your group'} can read this`, line: 'Once it is saved' }
    : whoCanRead(note, isOwn || isDraft, authorName);
}
