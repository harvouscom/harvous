/**
 * Notebooks you have finished. Finishing one only moves it from the shelf to your library: nothing in
 * it changes, and for a group's notebook it is your own shelf that changes, nobody else's.
 *
 * Kept in this browser for now. Keeping it with the account needs a place in the live database.
 */
import { useSyncExternalStore } from 'react';
import { toast } from '@/utils/toast';
import type { Cover, Glyph, Notebook } from './shelf';

const KEY = 'harvous-4-finished';
/** `/?notebook=finished`, the library. */
export const LIBRARY = 'finished';
/** Up to this many lie in a pile. More stand in a row. */
export const PILE = 5;

type When = Record<string, string>;
let memory: When | null = null;
const listeners = new Set<() => void>();

function read(): When {
  if (memory) return memory;
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    memory = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as When) : {};
  } catch {
    memory = {};
  }
  return memory;
}
function write(next: When): void {
  memory = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* it still holds for this visit */
  }
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useFinished = () => useSyncExternalStore(subscribe, read, read);

export function studyAgain(id: string, title: string): void {
  const { [id]: _gone, ...rest } = read();
  write(rest);
  toast.success(`${title} is back on your shelf`);
}
export function finish(id: string, title: string): void {
  write({ ...read(), [id]: new Date().toISOString() });
  toast.success(`${title} is finished`, { action: { label: 'Undo', onAction: () => studyAgain(id, title) } });
}

export type Done = { notebook: Notebook; at: Date };

export function splitFinished(notebooks: Notebook[], when: When): { open: Notebook[]; done: Done[] } {
  const done: Done[] = [];
  const open = notebooks.filter((notebook) => {
    const at = new Date(when[notebook.id] ?? NaN);
    /* This year's own notebook closes with the year, not by hand. */
    if (Number.isNaN(at.getTime()) || notebook.target.kind === 'all-notes') return true;
    done.push({ notebook, at });
    return false;
  });
  return { open, done: done.sort((a, b) => b.at.getTime() - a.at.getTime()) };
}

export function byYear(done: Done[]): { year: number; items: Done[] }[] {
  const years = new Map<number, Done[]>();
  for (const one of done) years.set(one.at.getFullYear(), [...(years.get(one.at.getFullYear()) ?? []), one]);
  return [...years].sort(([a], [b]) => b - a).map(([year, items]) => ({ year, items }));
}

export const finishedLine = (done: Done[]) => {
  const years = byYear(done);
  const count = done.length === 1 ? '1 notebook' : `${done.length} notebooks`;
  return years.length > 1 ? `${count} since ${years.at(-1)!.year}` : count;
};
export const finishedIn = (at: Date) => `Finished ${at.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`;

/** Three years of made-up notebooks, for `/?try=finished` on the test site. */
const MADE: [Cover, Glyph, string, number][] = [
  ['orange', 'dove', 'Galatians', 14], ['purple', 'star', 'Advent', 9], ['blue', 'sailboat', 'Jonah', 6], ['ochre', 'bread', 'The Lord’s Prayer', 7],
  ['green', 'seedling', 'Ruth', 8], ['pink', 'heart', 'Marriage', 11], ['blue', 'scroll', 'Songs of Ascent', 15], ['orange', 'mountain', 'Exodus', 31],
  ['purple', 'crown', 'Esther', 8], ['green', 'flame', 'James', 10], ['pink', 'cross', 'Easter week', 7], ['ochre', 'sun', 'Proverbs', 29],
  ['blue', 'water', 'Baptism', 5], ['purple', 'church', 'Foundations', 12], ['orange', 'flame', 'Acts', 26], ['green', 'tree', 'Genesis', 38],
  ['pink', 'bread', 'Communion', 5], ['ochre', 'key', 'Parables', 13], ['blue', 'scroll', 'Hebrews', 17], ['purple', 'star', 'Christmas', 6],
];
export function madeUp(now: Date): Done[] {
  return MADE.map(([cover, glyph, title, pages], i) => ({
    at: new Date(now.getFullYear(), now.getMonth() - 1 - Math.floor(i * 1.8), 12),
    notebook: {
      id: `made-${i}`, title, cover, glyph, pages, next: null, line: '', fresh: 0, year: now.getFullYear(), book: null,
      who: i % 3 === 0 ? { kind: 'people', label: '4 people' } : { kind: 'you', label: 'Only you' }, target: { kind: 'folder', id: `made-${i}`, name: title },
    },
  }));
}
