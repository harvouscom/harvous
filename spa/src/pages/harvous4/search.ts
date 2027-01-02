/** What search looks through, and how what it finds is ordered. */
import type { Notebook } from './shelf';

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Every word you typed is somewhere in it. "Abid" finds "abide". */
export function holdsWords(query: string, ...texts: (string | null | undefined)[]): boolean {
  const all = texts.filter(Boolean).join(' ').toLowerCase();
  const asked = words(query);
  return asked.length > 0 && asked.every((word) => all.includes(word));
}

/** Titles that start with it come first, then the order they came in. */
export function byTitle<T>(items: T[], query: string, title: (item: T) => string): T[] {
  const asked = query.trim().toLowerCase();
  const rank = (item: T) => {
    const name = title(item).toLowerCase();
    return name.startsWith(asked) ? 0 : holdsWords(query, name) ? 1 : 2;
  };
  return items.map((item, at) => ({ item, at, rank: rank(item) })).sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ item }) => item);
}

export const findNotebooks = (notebooks: Notebook[], query: string): Notebook[] =>
  byTitle(notebooks.filter((n) => holdsWords(query, n.title, n.who.kind === 'church' ? n.who.label : null)), query, (n) => n.title);

/** The same page can come from several places. The first one that names it stays. */
export function oncePerPage<T extends { id: string }>(...lists: T[][]): T[] {
  const seen = new Set<string>();
  return lists.flat().filter(({ id }) => {
    const bare = id.replace(/^note_/, '');
    if (seen.has(bare)) return false;
    seen.add(bare);
    return true;
  });
}
