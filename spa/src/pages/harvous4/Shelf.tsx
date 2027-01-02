/**
 * The shelf: an alcove with a real board (Derek, 2027-01-01, canvas page 13, B), four ways to sort it.
 *
 * Covers never change with the sort. Only the order does, and in Year they turn to show their spines.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import type { ScriptureIndexBook } from '../../hooks/queries/usePrototypeSpaceScriptureIndex';
import { formatServiceTime } from '../../lib/church-services';
import { parseLocalDateInput } from '../../lib/proto-date-picker';
import { NotebookCover, NotebookSpine } from './Notebook';
import {
  OLD_TESTAMENT_BOOKS,
  sortByNext,
  spineWidth,
  splitByBible,
  splitByWeek,
  splitByYear,
  usualPages,
  whenLabel,
  type Notebook,
} from './shelf';

const SORTS = [
  { id: 'next', label: 'Next', hint: 'Whatever is next comes first' },
  { id: 'bible', label: 'Bible', hint: 'Darker books hold more of your notes' },
  { id: 'week', label: 'Week', hint: 'The next seven days' },
  { id: 'year', label: 'Year', hint: 'Thicker ones hold more than your usual' },
] as const;
type Sort = (typeof SORTS)[number]['id'];

const SORT_KEY = 'harvous-4-shelf-sort';
const COLUMN = 122;
const ROWS = 3;

function readSort(): Sort {
  try {
    const stored = window.localStorage.getItem(SORT_KEY);
    return SORTS.find((sort) => sort.id === stored)?.id ?? 'next';
  } catch {
    return 'next';
  }
}

/** How many covers stand side by side: three on a phone, and as many as fit from there. */
function useColumns(ref: RefObject<HTMLElement | null>): number {
  const [columns, setColumns] = useState(() => (window.innerWidth < 900 ? 3 : 6));
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => setColumns(Math.max(3, Math.floor((element.clientWidth - 16) / COLUMN)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return columns;
}

function rowsOf<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

export function Board({ children, columns, loose = false }: { children: ReactNode; columns?: number; loose?: boolean }) {
  return (
    <div
      className={`h4-shelf__row${loose ? ' h4-shelf__row--loose' : ''}`}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      <span className="h4-shelf__wall" aria-hidden />
      <span className="h4-shelf__board" aria-hidden />
      {children}
    </div>
  );
}

const WHO_ICON = { you: 'lock', people: 'user-group', church: 'church' } as const;

export function Standing({ notebook, now, onOpen }: { notebook: Notebook; now: Date; onOpen: (n: Notebook) => void }) {
  const when = whenLabel(notebook.next, now);
  const today = when?.startsWith('To') && !when.startsWith('Tomorrow');
  return (
    <button type="button" className="h4-standing" onClick={() => onOpen(notebook)}>
      <span className="h4-standing__cover">
        <NotebookCover notebook={notebook} />
      </span>
      <span className="h4-standing__title">{notebook.title}</span>
      <span className={`h4-standing__line${today || notebook.fresh > 0 ? ' h4-standing__line--now' : ''}`}>
        {when ?? notebook.line}
      </span>
      <span className="h4-standing__who">
        <Icon name={WHO_ICON[notebook.who.kind]} size={11} aria-hidden />
        <span>{notebook.who.label}</span>
      </span>
    </button>
  );
}

/** A dashed place on a new shelf, for what could stand there. */
export type OpenPlace = { id: string; icon: IconName; title: string; line: string; count?: number; onOpen: () => void };

function Waiting({ place }: { place: OpenPlace }) {
  return (
    <button type="button" className="h4-standing" onClick={place.onOpen}>
      <span className="h4-standing__cover">
        <span className="h4-blank" aria-hidden>{place.count ? <strong>+{place.count}</strong> : <Icon name={place.icon} size={18} />}</span>
      </span>
      <span className="h4-standing__title">{place.title}</span>
      <span className="h4-standing__line">{place.line}</span>
    </button>
  );
}

function NewNotebook({ onNew }: { onNew: () => void }) {
  return (
    <button type="button" className="h4-standing" onClick={onNew}>
      <span className="h4-standing__cover">
        <span className="h4-blank" aria-hidden>
          <Icon name="plus" size={14} />
          <span>New</span>
        </span>
      </span>
      <span className="h4-standing__title">New notebook</span>
    </button>
  );
}

/** The books between your notebooks, as plain spines: the darker, the more you have written on it. */
function BibleRow({
  notebooks,
  from,
  to,
  books,
  now,
  onOpen,
}: {
  notebooks: Notebook[];
  from: number;
  to: number;
  books: Map<number, number>;
  now: Date;
  onOpen: (n: Notebook) => void;
}) {
  const most = Math.max(1, ...books.values());
  const items: ReactNode[] = [];
  for (let order = from; order < to; order += 1) {
    const here = notebooks.filter((n) => n.book === order);
    if (here.length) {
      items.push(...here.map((n) => <Standing key={n.id} notebook={n} now={now} onOpen={onOpen} />));
      continue;
    }
    const notes = books.get(order) ?? 0;
    const tall = 0.56 + ((order * 7) % 5) * 0.075;
    items.push(
      <span
        key={order}
        className="h4-book"
        aria-hidden
        style={{
          height: `calc(var(--h4-cover-h) * ${tall})`,
          marginTop: `calc(var(--h4-cover-h) * ${1 - tall})`,
          ...(notes > 0 ? { background: '#1679ad', opacity: 0.25 + 0.6 * Math.sqrt(notes / most) } : {}),
        }}
      />,
    );
  }
  return <Board loose>{items}</Board>;
}

export default function Shelf({
  notebooks,
  scriptureBooks,
  now,
  onOpen,
  onNew,
  places = [],
}: {
  notebooks: Notebook[];
  scriptureBooks: ScriptureIndexBook[];
  now: Date;
  onOpen: (notebook: Notebook) => void;
  onNew: () => void;
  /** On a new shelf these stand in for the plain New. */
  places?: OpenPlace[];
}) {
  const ref = useRef<HTMLElement>(null);
  const columns = useColumns(ref);
  const [sort, setSort] = useState<Sort>(readSort);
  const choose = (next: Sort) => {
    setSort(next);
    try {
      window.localStorage.setItem(SORT_KEY, next);
    } catch {
      /* the choice still holds for this visit */
    }
  };

  const books = useMemo(() => new Map(scriptureBooks.map((b) => [b.bookOrder, b.noteCount])), [scriptureBooks]);
  const [all, setAll] = useState(false);
  const standing = (items: Notebook[], withNew = false, last?: OpenPlace) =>
    rowsOf<Notebook | OpenPlace | null>(last ? [...items, last] : withNew ? [...items, ...(places.length ? places : [null])] : items, columns).map((row, i) => (
      <Board key={i} columns={columns}>
        {row.map((n) =>
          n && 'onOpen' in n ? (
            <Waiting key={n.id} place={n} />
          ) : n ? (
            <Standing key={n.id} notebook={n} now={now} onOpen={onOpen} />
          ) : (
            <NewNotebook key="new" onNew={onNew} />
          ),
        )}
      </Board>
    ));

  const body = () => {
    if (sort === 'bible') {
      const split = splitByBible(notebooks);
      const testament = (title: string, items: Notebook[], from: number, to: number) => (
        <section className="h4-shelf__group">
          <h3 className="h4-shelf__label">{title}</h3>
          {/* With more notebooks than fit beside the books, the books step aside. */}
          {items.length <= Math.floor(columns / 2) ? (
            <BibleRow notebooks={items} from={from} to={to} books={books} now={now} onOpen={onOpen} />
          ) : (
            standing(items)
          )}
        </section>
      );
      return (
        <>
          {testament('Old Testament', split.old, 0, OLD_TESTAMENT_BOOKS)}
          {testament('New Testament', split.new, OLD_TESTAMENT_BOOKS, 66)}
          <section className="h4-shelf__group">
            <h3 className="h4-shelf__label">Not in one book</h3>
            {standing(split.none, true)}
          </section>
        </>
      );
    }
    if (sort === 'week') {
      const split = splitByWeek(notebooks, now);
      return (
        <>
          {split.today.length ? (
            <section className="h4-shelf__group">
              <h3 className="h4-shelf__heading">Today</h3>
              {standing(split.today)}
            </section>
          ) : null}
          {split.later.length ? (
            <section className="h4-shelf__group">
              <h3 className="h4-shelf__heading">Later this week</h3>
              <ul className="h4-days">
                {split.later.flatMap(({ date, items }) =>
                  items.map((n, i) => {
                    const day = parseLocalDateInput(date)!;
                    return (
                      <li key={n.id}>
                        <button type="button" className="h4-day" onClick={() => onOpen(n)}>
                          <span className="h4-day__date">
                            {i === 0 ? (
                              <>
                                <strong>{day.toLocaleDateString(undefined, { weekday: 'short' })}</strong>
                                <span>{day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                              </>
                            ) : null}
                          </span>
                          <NotebookCover notebook={n} small />
                          <span className="h4-day__text">
                            <strong>{n.title}</strong>
                            <span>{formatServiceTime(n.next?.time) ?? n.who.label}</span>
                          </span>
                        </button>
                      </li>
                    );
                  }),
                )}
              </ul>
            </section>
          ) : null}
          <section className="h4-shelf__group">
            <h3 className="h4-shelf__heading">No day this week</h3>
            {standing(split.none, true)}
          </section>
        </>
      );
    }
    if (sort === 'year') {
      const usual = usualPages(notebooks);
      return splitByYear(notebooks).map(({ year, items }) => (
        <section key={year} className="h4-year">
          <h3 className="h4-year__label">
            <strong>{year}</strong>
            <span>{items.length === 1 ? '1 notebook' : `${items.length} notebooks`}</span>
          </h3>
          <Board loose>
            {items.map((n) => (
              <NotebookSpine key={n.id} notebook={n} width={spineWidth(n.pages, usual)} onOpen={() => onOpen(n)} />
            ))}
          </Board>
        </section>
      ));
    }
    const inOrder = sortByNext(notebooks, now);
    /* Two full rows and a bit are enough to look along. The rest are one press away. */
    const room = columns * ROWS - 1;
    if (all || inOrder.length <= room + 1) return standing(inOrder, true);
    const more: OpenPlace = {
      id: 'all', icon: 'layer-group', title: 'See all', line: `${inOrder.length} open`, count: inOrder.length - room, onOpen: () => setAll(true),
    };
    return standing(inOrder.slice(0, room), false, more);
  };

  return (
    <section ref={ref} className="h4-shelf" aria-label="Your shelf">
      <div className="h4-shelf__bar">
        <div className="h4-switch" role="group" aria-label="Sort the shelf">
          {SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="h4-switch__option"
              aria-pressed={sort === option.id}
              onClick={() => choose(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="h4-shelf__hint">{SORTS.find((option) => option.id === sort)!.hint}</p>
      </div>
      {body()}
    </section>
  );
}
