/**
 * Notebooks you have finished. Finishing one only moves it from the shelf to your library: nothing in
 * it changes, and for a group's notebook it is your own shelf that changes, nobody else's.
 *
 * Kept with the account. The shelf moves at once, and moves back if it could not be saved.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from '@/utils/toast';
import { useAuthReady } from '../../hooks/useAuthReady';
import { api } from '../../lib/api';
import { toastError } from '../../lib/error-copy';
import type { Cover, Glyph, Notebook } from './shelf';

/** Where this browser kept them before the account did. Handed over once, then removed. */
const OLD_KEY = 'harvous-4-finished';
const PATH = '/api/notebooks/finished';
export const FINISHED_KEY = ['prototype', 'finished-notebooks'] as const;
/** `/?notebook=finished`, the library. */
export const LIBRARY = 'finished';
/** Up to this many lie in a pile. More stand in a row. */
export const PILE = 5;

type When = Record<string, string>;
const NONE: When = {};

function keptHere(): When {
  try {
    const stored = JSON.parse(window.localStorage.getItem(OLD_KEY) ?? '{}') as unknown;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(Object.entries(stored).filter(([, at]) => typeof at === 'string' && !Number.isNaN(Date.parse(at))));
  } catch {
    return {};
  }
}
/** What the account has, and what only this browser knew until now. */
export async function loadFinished(): Promise<When> {
  const { finished } = await api.get<{ finished: When }>(PATH);
  const only = Object.entries(keptHere()).filter(([id]) => !finished[id]);
  await Promise.all(only.map(([id, at]) => api.put(PATH, { notebookId: id, finishedAt: at })));
  try { window.localStorage.removeItem(OLD_KEY); } catch { /* handed over again next time */ }
  return { ...finished, ...Object.fromEntries(only) };
}

/** `settled` is false only while the first answer is on its way, so a finished one never flashes on the shelf. */
export function useFinished(): { when: When; settled: boolean } {
  const authReady = useAuthReady();
  const { data, isPending, failureCount, fetchStatus } = useQuery({ queryKey: FINISHED_KEY, enabled: authReady, queryFn: loadFinished });
  return { when: data ?? NONE, settled: !isPending || failureCount > 0 || fetchStatus === 'paused' };
}

export function finishing(client: QueryClient) {
  const put = (id: string, at: string | null) =>
    client.setQueryData<When>(FINISHED_KEY, (now = NONE) => {
      const { [id]: _was, ...rest } = now;
      return at ? { ...rest, [id]: at } : rest;
    });
  const at = (id: string) => client.getQueryData<When>(FINISHED_KEY)?.[id] ?? null;
  /** False when it could not be saved, and then it is back as it was. */
  const save = async (id: string, next: string | null): Promise<boolean> => {
    // An answer already on its way would undo this on screen.
    await client.cancelQueries({ queryKey: FINISHED_KEY });
    const was = at(id);
    put(id, next);
    try {
      await api.put(PATH, { notebookId: id, finishedAt: next });
      return true;
    } catch (error) {
      if (at(id) === next) put(id, was);
      toastError(error, next ? 'Could not finish it. It is still on your shelf.' : 'Could not put it back on your shelf.');
      return false;
    } finally {
      void client.invalidateQueries({ queryKey: FINISHED_KEY });
    }
  };
  const studyAgain = async (id: string, title: string) => {
    if (await save(id, null)) toast.success(`${title} is back on your shelf`);
  };
  return {
    studyAgain,
    finish: async (id: string, title: string) => {
      if (!(await save(id, new Date().toISOString()))) return;
      toast.success(`${title} is finished`, { action: { label: 'Undo', onAction: () => void studyAgain(id, title) } });
    },
    /** A folder's id comes from its name, so a new name takes the date along. */
    renamed: async (from: string, to: string) => {
      const date = at(from);
      if (date && from !== to && (await save(to, date))) await save(from, null);
    },
  };
}
export function useFinishing() {
  const client = useQueryClient();
  return useMemo(() => finishing(client), [client]);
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
