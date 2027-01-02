/** One chapter seen as what you have on it (canvas pages 4 and 5: "B and C with a switch"). */
import { useSyncExternalStore } from 'react';
import type { ChapterHighlight } from '../../hooks/queries/usePrototypeChapterHighlights';
import type { ChapterNoteAnchor } from '../../hooks/queries/usePrototypeChapterNotes';

/** `yours` and `map` are this screen. `whole` is the reader people already know. */
export type ChapterView = 'yours' | 'map' | 'whole';
const KEY = 'harvous-4-chapter-view';
const listeners = new Set<() => void>();

const isView = (value: string | null): value is ChapterView => value === 'yours' || value === 'map' || value === 'whole';
let now: ChapterView | null = null;
function read(): ChapterView {
  if (now) return now;
  try {
    const kept = window.localStorage.getItem(KEY);
    now = isView(kept) ? kept : 'yours';
  } catch {
    now = 'yours';
  }
  return now;
}
export function setChapterView(next: ChapterView): void {
  now = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* this visit only */ }
  listeners.forEach((tell) => tell());
}
export const useChapterView = () =>
  useSyncExternalStore((tell) => { listeners.add(tell); return () => listeners.delete(tell); }, read, () => 'yours' as const);

export type VerseMarks = { accent: string | null; excerpts: { text: string; accent: string }[]; notes: ChapterNoteAnchor[] };

/** "Romans 8:15-17" covers 15 to 17. Without verses it covers the whole chapter, which marks none. */
function span(reference: string | null): [number, number] | null {
  const verses = /:(\d+)(?:\s*[-–]\s*(\d+))?/.exec(reference ?? '');
  if (!verses) return null;
  const from = Number(verses[1]);
  return [from, Math.max(from, Number(verses[2] ?? from))];
}

/** A note sits under the first verse it names, and its dot is on every verse it covers. */
export function marksByVerse(highlights: ChapterHighlight[], anchors: ChapterNoteAnchor[], last: number): Map<number, VerseMarks> {
  const marks = new Map<number, VerseMarks>();
  const at = (verse: number) => {
    const have = marks.get(verse) ?? { accent: null, excerpts: [], notes: [] };
    marks.set(verse, have);
    return have;
  };
  for (const highlight of highlights) {
    const covers = span(highlight.scriptureReference);
    if (!covers) continue;
    for (let verse = covers[0]; verse <= Math.min(covers[1], last); verse += 1) {
      if (highlight.spanKey && highlight.excerpt) at(verse).excerpts.push({ text: highlight.excerpt, accent: highlight.highlightAccent });
      else at(verse).accent = highlight.highlightAccent;
    }
  }
  for (const note of anchors) {
    const to = note.chapterEnd ? last : Math.min(note.verseEnd ?? note.verse, last);
    for (let verse = note.verse; verse <= to; verse += 1) {
      const have = at(verse);
      if (!have.notes.some((other) => other.noteId === note.noteId)) have.notes.push(note);
    }
  }
  return marks;
}

/** A verse cut where a marked phrase begins and ends. */
export function pieces(text: string, excerpts: { text: string; accent: string }[]): { text: string; accent: string | null }[] {
  const cuts = excerpts
    .map((excerpt) => ({ at: text.indexOf(excerpt.text), ...excerpt }))
    .filter((cut) => cut.at >= 0 && cut.text)
    .sort((a, b) => a.at - b.at);
  const out: { text: string; accent: string | null }[] = [];
  let from = 0;
  for (const cut of cuts) {
    if (cut.at < from) continue;
    if (cut.at > from) out.push({ text: text.slice(from, cut.at), accent: null });
    out.push({ text: cut.text, accent: cut.accent });
    from = cut.at + cut.text.length;
  }
  if (from < text.length) out.push({ text: text.slice(from), accent: null });
  return out;
}

/** "2 highlights and 3 notes", or nothing when there are none. */
export function whatYouMarked(marks: Map<number, VerseMarks>, from: number, to: number): string | null {
  let highlights = 0;
  const notes = new Set<string>();
  for (let verse = from; verse <= to; verse += 1) {
    const have = marks.get(verse);
    if (!have) continue;
    highlights += have.excerpts.length + (have.accent ? 1 : 0);
    have.notes.forEach((note) => notes.add(note.noteId));
  }
  const said = [
    highlights ? `${highlights} ${highlights === 1 ? 'highlight' : 'highlights'}` : null,
    notes.size ? `${notes.size} ${notes.size === 1 ? 'note' : 'notes'}` : null,
  ].filter(Boolean);
  return said.length ? said.join(' and ') : null;
}
