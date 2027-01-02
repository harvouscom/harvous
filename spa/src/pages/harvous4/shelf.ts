/**
 * What stands on the shelf, and in what order.
 *
 * Harvous 4 has one kind of thing, a notebook, and today's data has several: shared spaces, church
 * channels, Threads, study plans and the folders someone made. Nothing is moved or renamed on the server. This reads what is
 * there and calls each one a notebook, so the same account opens in either version.
 */
import type { NavSpace, NavigationData } from '../../hooks/queries/useNavigation';
import type { StudyThreadCluster } from '../../hooks/queries/usePrototypeStudyThreads';
import type { OwnFolder } from '../../hooks/queries/useOwnFolders';
import type { ReadingPlanStep } from '../../hooks/queries/useReadingPlans';
import { formatServiceTime, type ChurchContextCard } from '../../lib/church-services';
import { parseLocalDateInput } from '../../lib/proto-date-picker';
import { normalizeFolderKey } from '@/utils/note-folder-display';
import { canonicalBookOrderMap } from '@/utils/scripture-passage-drill';
import { starterOf } from './starters';

export const COVERS = ['orange', 'pink', 'ink', 'purple', 'ochre', 'blue', 'green'] as const;
export type Cover = (typeof COVERS)[number];

export type Glyph =
  | 'dove' | 'heart' | 'hourglass' | 'church' | 'key' | 'scroll' | 'bread' | 'seedling' | 'star'
  | 'tree' | 'flame' | 'sailboat' | 'sun' | 'mountain' | 'crown' | 'cross' | 'water';

export type NotebookTarget =
  | { kind: 'space'; space: NavSpace }
  | { kind: 'thread'; threadId: string }
  | { kind: 'folder'; id: string; name: string }
  | { kind: 'page'; noteId: string }
  | { kind: 'all-notes' };

export type Notebook = {
  id: string;
  title: string;
  cover: Cover;
  glyph: Glyph;
  /** The next time its people meet, when one is planned. */
  next: { date: string; time: string | null } | null;
  /** The line under the title when no meeting is planned. */
  line: string;
  /** "Only you", "4 people" or the church's name. */
  who: { kind: 'you' | 'people' | 'church'; label: string };
  pages: number | null;
  fresh: number;
  year: number;
  /** The Bible book it is about, in canon order, when its title or next passage names one. */
  book: number | null;
  target: NotebookTarget;
};

/** Malachi is the last of the 39, counted from zero. */
export const OLD_TESTAMENT_BOOKS = 39;
const ALL_BOOKS = 66;

const SPACE_COVERS: Record<string, Cover> = {
  orange: 'orange', pink: 'pink', red: 'pink', purple: 'purple', yellow: 'ochre', blue: 'blue', green: 'green',
};

/** First match wins, so the particular words come before the general ones. */
const GLYPH_WORDS: [RegExp, Glyph][] = [
  [/spirit|pentecost|acts\b|romans/i, 'dove'],
  [/church|foundations|member/i, 'church'],
  [/sermon|message|teaching/i, 'key'],
  [/prayer|bread|supper|communion/i, 'bread'],
  [/advent|epiphany/i, 'star'],
  [/christmas|garden|genesis/i, 'tree'],
  [/easter|lent|cross|gospel/i, 'cross'],
  [/jonah|sea\b/i, 'sailboat'],
  [/ruth|grow|season|parable/i, 'seedling'],
  [/king|samuel|david|esther/i, 'crown'],
  [/baptis|water|exodus/i, 'water'],
  [/exod|sinai|mount|isaiah/i, 'mountain'],
  [/james|fire|revelation/i, 'flame'],
  [/family|marriage|love|home|luke/i, 'heart'],
  [/morning|hope|joy|proverb/i, 'sun'],
  [/psalm|hebrews|timothy|scripture/i, 'scroll'],
];
const PLAIN_GLYPHS: Glyph[] = ['seedling', 'sun', 'scroll', 'heart', 'star', 'mountain', 'flame', 'tree'];

function hash(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function glyphFor(title: string, id: string): Glyph {
  return GLYPH_WORDS.find(([words]) => words.test(title))?.[1] ?? PLAIN_GLYPHS[hash(id) % PLAIN_GLYPHS.length];
}

/** The space's own color when it has one, otherwise one that stays the same for that notebook. */
export function coverFor(color: string | null | undefined, id: string): Cover {
  return SPACE_COVERS[(color ?? '').toLowerCase()] ?? COVERS[hash(id) % COVERS.length];
}

let bookNames: { name: RegExp; order: number }[] | null = null;
/** The Bible book a title names. "1 John" is looked for before "John". */
export function bookIn(text: string | null | undefined): number | null {
  if (!text) return null;
  bookNames ??= [...canonicalBookOrderMap()]
    .filter(([, order]) => order < ALL_BOOKS)
    .sort(([a], [b]) => b.length - a.length)
    .map(([name, order]) => ({ name: new RegExp(`(^|[^\\p{L}\\d])${name}s?([^\\p{L}]|$)`, 'iu'), order }));
  const singular = text.replace(/\bPsalm\b/gi, 'Psalms');
  return bookNames.find(({ name }) => name.test(singular))?.order ?? null;
}

const pagesLabel = (n: number) => (n === 0 ? 'Nothing yet' : n === 1 ? '1 page' : `${n} pages`);

/** A folder is known by its name, and a name does not belong in an address. */
export const folderId = (name: string) => `folder_${hash(normalizeFolderKey(name)).toString(36)}`;

/** The folders written in last stand on the shelf. An imported library can hold hundreds. */
export const FOLDERS_ON_SHELF = 12;

/** Finished ones stand in the library instead, however long ago they were written in, and leave their place free. */
export function foldersToStand<T extends { name: string }>(folders: T[], finished: Record<string, string>): T[] {
  let open = 0;
  return folders.filter((folder) => Boolean(finished[folderId(folder.name)]) || (open += 1) <= FOLDERS_ON_SHELF);
}

export type ShelfInput = {
  navigation: NavigationData | undefined;
  threads: StudyThreadCluster[];
  plans: ReadingPlanStep[];
  /** The folders you made, newest writing first. */
  folders: OwnFolder[];
  gatherings: ChurchContextCard[];
  /** How many notes you have written, all told. */
  noteCount: number;
  now: Date;
};

export function buildNotebooks({ navigation, threads, plans, folders, gatherings, noteCount, now }: ShelfInput): Notebook[] {
  const thisYear = now.getFullYear();
  const yearOf = (iso: string | null | undefined) => {
    const date = iso ? new Date(iso) : null;
    return date && !Number.isNaN(date.getTime()) ? date.getFullYear() : thisYear;
  };
  const gatheringFor = new Map(gatherings.map((card) => [card.source.spaceId, card.service]));

  const shared = [...(navigation?.spaces ?? []), ...(navigation?.memberOfSpaces ?? [])]
    .filter((space) => space.type && space.type !== 'personal')
    .filter((space, i, all) => all.findIndex((other) => other.id === space.id) === i);

  const notebooks: Notebook[] = shared.map((space) => {
    const service = gatheringFor.get(space.id);
    const fresh = space.newNoteCount ?? 0;
    return {
      id: space.id,
      title: space.title,
      cover: coverFor(space.color, space.id),
      glyph: space.orgId ? 'church' : glyphFor(space.title, space.id),
      next: service ? { date: service.serviceDate, time: service.serviceTime ?? null } : null,
      line: fresh > 0 ? `${fresh} new` : 'Whenever',
      who: space.orgId
        ? { kind: 'church', label: space.churchName?.trim() || 'Your church' }
        : space.memberCount > 1
          ? { kind: 'people', label: `${space.memberCount} people` }
          : { kind: 'you', label: 'Only you' },
      pages: null,
      fresh,
      year: yearOf(space.createdAt),
      book: bookIn(space.title) ?? bookIn(service?.reference),
      target: { kind: 'space', space },
    };
  });

  const you = { kind: 'you', label: 'Only you' } as const;
  notebooks.push({
    id: `year-${thisYear}`, title: String(thisYear), cover: 'ink', glyph: 'hourglass', next: null,
    line: pagesLabel(noteCount), who: you, pages: noteCount, fresh: 0, year: thisYear, book: null,
    target: { kind: 'all-notes' },
  });

  for (const plan of plans) {
    notebooks.push({
      id: plan.threadId, title: plan.title, cover: coverFor(plan.color, plan.threadId),
      glyph: glyphFor(plan.title, plan.threadId), next: null,
      line: plan.currentIndex > 0 ? `${plan.currentIndex} of ${plan.total}` : pagesLabel(plan.total),
      who: you, pages: plan.total, fresh: 0, year: thisYear, book: bookIn(plan.title),
      target: plan.currentNoteId
        ? { kind: 'page', noteId: plan.currentNoteId }
        : { kind: 'thread', threadId: plan.threadId },
    });
  }

  /* Connected notes that nobody has named are a suggestion, not a notebook someone made. */
  for (const thread of threads) {
    const title = thread.title?.trim();
    if (!title || !(thread.hasCustomTitle || thread.studyThreadPinned)) continue;
    notebooks.push({
      id: thread.id, title, cover: coverFor(null, thread.id), glyph: glyphFor(title, thread.id), next: null,
      line: pagesLabel(thread.noteCount), who: you, pages: thread.noteCount, fresh: 0,
      year: yearOf(thread.updatedAt), book: bookIn(title), target: { kind: 'thread', threadId: thread.id },
    });
  }

  for (const folder of folders) {
    const id = folderId(folder.name);
    const starter = starterOf(folder.name, folder.pages);
    const started = folder.pages.length;
    notebooks.push({
      id, title: folder.name, cover: starter?.cover ?? coverFor(null, id), glyph: starter?.glyph ?? glyphFor(folder.name, id),
      next: null,
      line: starter?.pages.length ? `${Math.min(started, starter.pages.length)} of ${starter.pages.length}` : pagesLabel(started), who: you, pages: folder.pages.length, fresh: 0,
      year: yearOf(folder.updatedAt), book: bookIn(folder.name), target: { kind: 'folder', id, name: folder.name },
    });
  }
  return notebooks;
}

/** Whole days from today to a 'YYYY-MM-DD' on the wall calendar. */
export function daysUntil(date: string, now: Date): number | null {
  const then = parseLocalDateInput(date);
  if (!then) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime() - today.getTime()) / 86_400_000);
}

/** "Tonight, 7:00 PM", "Sunday, 9:30 AM", or nothing once it has passed or is over a week away. */
export function whenLabel(next: Notebook['next'], now: Date): string | null {
  const days = next ? daysUntil(next.date, now) : null;
  if (!next || days === null || days < 0 || days > 6) return null;
  const evening = Number(next.time?.slice(0, 2)) >= 17;
  const day =
    days === 0
      ? evening ? 'Tonight' : 'Today'
      : days === 1
        ? 'Tomorrow'
        : parseLocalDateInput(next.date)!.toLocaleDateString(undefined, { weekday: 'long' });
  const time = formatServiceTime(next.time);
  return time ? `${day}, ${time}` : day;
}

const isSoon = (notebook: Notebook, now: Date) => whenLabel(notebook.next, now) !== null;

/** Whatever is next comes first: today's, then this year's own, then this week's, then what is new. */
export function sortByNext(notebooks: Notebook[], now: Date): Notebook[] {
  const rank = (notebook: Notebook) => {
    if (isSoon(notebook, now)) return daysUntil(notebook.next!.date, now) === 0 ? 0 : 2;
    if (notebook.target.kind === 'all-notes') return 1;
    return notebook.fresh > 0 ? 3 : 4;
  };
  const time = (notebook: Notebook) => (isSoon(notebook, now) ? `${notebook.next!.date} ${notebook.next!.time ?? '99'}` : '');
  return [...notebooks].sort((a, b) => rank(a) - rank(b) || time(a).localeCompare(time(b)));
}

export function splitByBible(notebooks: Notebook[]) {
  const named = notebooks.filter((n) => n.book !== null).sort((a, b) => a.book! - b.book!);
  return {
    old: named.filter((n) => n.book! < OLD_TESTAMENT_BOOKS),
    new: named.filter((n) => n.book! >= OLD_TESTAMENT_BOOKS),
    none: notebooks.filter((n) => n.book === null),
  };
}

export function splitByWeek(notebooks: Notebook[], now: Date) {
  const sorted = sortByNext(notebooks, now);
  const today = sorted.filter((n) => isSoon(n, now) && daysUntil(n.next!.date, now) === 0);
  const later = new Map<string, Notebook[]>();
  for (const n of sorted) {
    if (!isSoon(n, now) || today.includes(n)) continue;
    later.set(n.next!.date, [...(later.get(n.next!.date) ?? []), n]);
  }
  return {
    today,
    later: [...later].map(([date, items]) => ({ date, items })),
    none: sorted.filter((n) => !isSoon(n, now)),
  };
}

export function splitByYear(notebooks: Notebook[]): { year: number; items: Notebook[] }[] {
  const years = new Map<number, Notebook[]>();
  for (const n of notebooks) years.set(n.year, [...(years.get(n.year) ?? []), n]);
  return [...years].sort(([a], [b]) => b - a).map(([year, items]) => ({ year, items }));
}

/** A spine is one standard width, and grows to at most double when it holds more than your usual. */
export function spineWidth(pages: number | null, usual: number): number {
  if (!pages || usual <= 0) return 22;
  return Math.round(22 * Math.min(2, Math.max(1, Math.sqrt(pages / usual))));
}

export function usualPages(notebooks: Notebook[]): number {
  const counts = notebooks.flatMap((n) => (n.pages ? [n.pages] : [])).sort((a, b) => a - b);
  return counts.length ? counts[Math.floor(counts.length / 2)] : 0;
}

/**
 * The notebooks a page is in, and the one it lies on. A page is one page however many hold it. It lies
 * on the group's when it is open there, then on the one you opened it from, then on the first that
 * holds it, and on the year's when none does.
 */
export function notebooksOfPage({
  noteId, spaceId, navigation, threads, folders, openedFrom, startedIn = null, now,
}: Pick<ShelfInput, 'navigation' | 'threads' | 'folders' | 'now'> & {
  noteId: string | null;
  spaceId: string | null;
  openedFrom: string | null;
  /** The folder a page that is not saved yet was started in. */
  startedIn?: string | null;
}): { cover: Notebook; others: Notebook[] } {
  const all = buildNotebooks({ navigation, threads, folders, plans: [], gatherings: [], noteCount: 0, now });
  const bare = (id: string) => id.replace(/^space_/, '');
  const shared = spaceId
    ? all.find((n) => n.target.kind === 'space' && bare(n.target.space.id) === bare(spaceId))
    : undefined;
  const holds = ({ target }: Notebook) => {
    if (!noteId) return false;
    if (target.kind === 'thread') {
      return target.threadId === noteId || !!threads.find((t) => t.id === target.threadId)?.memberIds.includes(noteId);
    }
    return target.kind === 'folder' && !!folders.find((f) => f.name === target.name)?.pages.some((p) => p.id === noteId);
  };
  const holding = all.filter(holds);
  const year = all.find((n) => n.target.kind === 'all-notes')!;
  const from = openedFrom === 'year' ? year : holding.find((n) => n.id === openedFrom);
  const begun = noteId || !startedIn ? undefined : all.find((n) => n.target.kind === 'folder' && n.target.name === startedIn);
  const cover = shared ?? begun ?? from ?? holding[0] ?? year;
  return { cover, others: holding.filter((n) => n !== cover) };
}
