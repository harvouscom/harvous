/** Search (canvas A5): the whole screen on a phone, a card near the top on a computer. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import Icon, { type IconName } from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug, orderedCanonBooks } from '@/utils/bible-book-chapters';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { readRecentSearchTerms, removeRecentSearchTerm, subscribeRecentSearches, type RecentSearchEntry } from '@/utils/recent-search-storage';
import { excerptAroundMatch, splitQueryMatches } from '@/utils/search-match-parts';
import { MIN_SEARCH_QUERY_LENGTH } from '@/utils/search-query';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { splitVerseSnippet, type VerseSnippetPart } from '@/utils/verse-search-snippet';
import { useLibrary } from '../../hooks/queries/useLibrary';
import { useNavigation } from '../../hooks/queries/useNavigation';
import { useNotesByReference } from '../../hooks/queries/useNotesByReference';
import { useOwnFolders } from '../../hooks/queries/useOwnFolders';
import { useProfile } from '../../hooks/queries/useProfile';
import { usePrototypeSpaceStudyThreadHighlights } from '../../hooks/queries/usePrototypeSpaceStudyThreadHighlights';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { useReadingPlans } from '../../hooks/queries/useReadingPlans';
import { useScriptureVerseSearch } from '../../hooks/queries/useScriptureVerseSearch';
import { useSearch, type SearchResult } from '../../hooks/queries/useSearch';
import { useActiveSpace } from '../../hooks/useActiveSpace';
import { useProtoDialogFocus } from '../../hooks/useProtoDialogFocus';
import { toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { followResource } from '../prototype/library-panel/use-open-resource';
import { useLibraryPanelSearch } from '../prototype/library-panel/use-library-panel-search';
import { useLibrarySearchHistory } from '../prototype/library-panel/use-library-search-history';
import SharedSpaceMemberAvatar from '../prototype/SharedSpaceMemberAvatar';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { buildScriptureReferenceResult } from '../prototype/sidebar-universal-search';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { readPassage } from './facing';
import { KEPT } from './Kept';
import { byBook, formatNoteDate, type KeptMark } from './kept';
import { NotebookCover } from './Notebook';
import NothingFound from './NothingFound';
import { pageTitle } from './open-notebook';
import { byTitle, findNotebooks, holdsWords, oncePerPage } from './search';
import { releaseKeyboard } from './search-keyboard';
import { buildNotebooks } from './shelf';
import { shown } from './starters';
import { useOpenNotebook } from './use-notebooks-of-page';
import './harvous-4.css';

const ROW = '.h4-seek__row';
const RECENT = 5;
const NONE: never[] = [];

type Page = { id: string; title: string; text: string; by: string | null; color: string | null; userId: string; space: string | null };
/** The server adds who wrote it when it looks inside a group. */
type Found = SearchResult & { authorDisplayName?: string; authorColor?: string; authorUserId?: string; isOwnNote?: boolean };

function Marked({ parts }: { parts: VerseSnippetPart[] }) {
  return <>{parts.map((part, i) => (part.match ? <mark key={i}>{part.text}</mark> : part.text))}</>;
}

function Row({ lead, title, line, query = '', onOpen, out = false }: {
  lead: ReactNode; title: string; line?: ReactNode; query?: string; onOpen: () => void; out?: boolean;
}) {
  return (
    <li>
      <button type="button" className="h4-line h4-seek__row" onClick={onOpen}>
        <span className="h4-seek__lead">{lead}</span>
        <span className="h4-line__text">
          <strong><Marked parts={splitQueryMatches(title, query)} /></strong>
          {line ? <span>{line}</span> : null}
        </span>
        <Icon name={out ? 'arrow-up-right-from-square' : 'caret-right'} size={11} className="h4-line__more" aria-hidden />
      </button>
    </li>
  );
}

const Tile = ({ icon }: { icon: IconName }) => <span className="h4-line__icon"><Icon name={icon} size={14} aria-hidden /></span>;

function Group<T>({ title, items, most, children }: { title: string; items: T[]; most: number; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <section>
      <header>
        <h2>{title}</h2>
        {items.length > most ? <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button> : null}
      </header>
      <ul>{(all ? items : items.slice(0, most)).map(children)}</ul>
    </section>
  );
}

function useRecents(): RecentSearchEntry[] {
  const [terms, setTerms] = useState<RecentSearchEntry[]>(NONE);
  useEffect(() => {
    const read = () => setTerms(readRecentSearchTerms(null, RECENT));
    read();
    return subscribeRecentSearches(null, read);
  }, []);
  return terms;
}

export default function Search() {
  const navigate = useNavigate();
  const { libraryPanelView, closeLibraryPanel, isMobileSidebar } = useProtoShell();
  const card = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const search = useLibraryPanelSearch(libraryPanelView?.querySeed);
  const query = search.debounced.trim();
  const close = () => closeLibraryPanel();
  useProtoDialogFocus({
    open: true,
    dialogRef: card,
    initialFocusRef: field,
    onDismiss: () => {
      if (!search.input) return close();
      search.clear();
      field.current?.focus();
    },
  });
  useLayoutEffect(releaseKeyboard, []);

  const { activeSpaceId, homeSpaceId, isSharedSpace, spaceTitle } = useActiveSpace();
  const home = homeSpaceId ?? undefined;
  const navigation = useNavigation().data;
  const threads = usePrototypeStudyThreads(home).data ?? NONE;
  const folders = useOwnFolders().data ?? NONE;
  const plans = useReadingPlans().data?.plans ?? NONE;
  const notes = useHomeNotes();
  const marks = usePrototypeSpaceStudyThreadHighlights(home).data ?? NONE;
  const library = useLibrary().data?.items ?? NONE;
  const translation = useProfile().data?.defaultTranslation || 'NET';
  const passage = useMemo(() => buildScriptureReferenceResult(query), [query]);

  const asked = query.length >= MIN_SEARCH_QUERY_LENGTH ? query : '';
  const own = useSearch(asked, { excludeLegacyScriptureNotes: true }, 'notes', { holdPreviousResults: true });
  const group = isSharedSpace && activeSpaceId ? activeSpaceId : null;
  const theirs = useSearch(group ? asked : '', { spaceId: group ?? '', excludeLegacyScriptureNotes: true }, 'notes', { holdPreviousResults: true });
  const verses = useScriptureVerseSearch(query, translation);
  const about = useNotesByReference(passage?.scriptureReference ?? null);
  const openNotebook = useOpenNotebook();
  const recents = useRecents();
  const now = new Date();

  const notebooks = useMemo(
    () => findNotebooks(buildNotebooks({ navigation, threads, folders, plans, gatherings: [], noteCount: notes.noteTotal ?? 0, now: new Date() }), query),
    [navigation, threads, folders, plans, notes.noteTotal, query],
  );

  const pages = useMemo<Page[]>(() => {
    if (!query) return NONE;
    const mine = (note: { id: string; title?: string | null; content?: string | null }): Page => ({
      id: note.id, title: pageTitle(note), text: stripHtmlForListPreview(note.content ?? '', 4000), by: null, color: null, userId: '', space: null,
    });
    const inGroup = ((theirs.data?.results ?? NONE) as Found[]).map((note) => ({
      ...mine(note), by: note.isOwnNote ? null : note.authorDisplayName ?? null, color: note.authorColor ?? null, userId: note.authorUserId ?? '', space: group,
    }));
    return byTitle(
      oncePerPage(
        group ? inGroup : NONE,
        ((own.data?.results ?? NONE) as Found[]).map(mine),
        (about.data?.notes ?? NONE).map(mine),
        notes.notes.filter((note) => holdsWords(query, pageTitle(note), note.content ? stripHtmlForListPreview(note.content, 4000) : '')).map(mine),
      ),
      query,
      (page) => page.title,
    );
  }, [query, group, theirs.data, own.data, about.data, notes.notes]);

  const marked = useMemo<KeptMark[]>(
    () => (query ? byBook(marks, orderedCanonBooks()).flatMap((book) => book.marks).filter((mark) => holdsWords(query, mark.words, mark.reference)) : NONE),
    [marks, query],
  );
  const resources = query ? library.filter((item) => holdsWords(query, item.title, item.sourceSiteName, item.sourceDomain)) : NONE;
  const inBible = query ? verses.data?.results ?? NONE : NONE;

  const count = (passage ? 1 : 0) + notebooks.length + pages.length + marked.length + resources.length + inBible.length;
  const waiting = Boolean(asked) && (own.isFetching || (Boolean(group) && theirs.isFetching) || verses.isFetching || about.isFetching);
  const failed = own.isError || theirs.isError;
  const { onResultsSettled } = useLibrarySearchHistory({ scope: null, live: search.input, settled: search.debounced });
  useEffect(() => {
    if (asked && !waiting && !failed) onResultsSettled({ query: asked, count });
  }, [asked, waiting, failed, count, onResultsSettled]);

  /* Each of these goes somewhere, so search is gone from behind the page it opens. */
  const go = (to: () => void) => () => {
    closeLibraryPanel({ preserveHistory: true });
    to();
  };
  const openPage = (id: string, space: string | null = null) =>
    go(() => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(id) }, search: space ? { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH, space: toPrototypeSpaceSearchParam(space) } : {} } as any));
  const read = (book: string, chapter: number, verse?: number) =>
    go(() => void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(book), chapter: String(chapter) }, search: verse ? { v: String(verse) } : {} }));
  const openMark = (mark: KeptMark) => {
    const at = readPassage(mark.reference);
    return at ? read(at.book, at.chapter, at.from) : mark.noteId ? openPage(mark.noteId) : close;
  };

  const around = (text: string) => <Marked parts={splitQueryMatches(excerptAroundMatch(text, query) ?? text.slice(0, 140), query)} />;
  const face = (page: Page) =>
    page.by ? (
      <SharedSpaceMemberAvatar userId={page.userId} displayName={page.by} userColor={page.color} className="h4-seek__who" />
    ) : <Tile icon="note-sticky" />;

  const onKeyDown = (event: KeyboardEvent) => {
    const rows = [...(card.current?.querySelectorAll<HTMLElement>(ROW) ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!rows.length) return;
      event.preventDefault();
      const next = at + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0) field.current?.focus();
      else rows[Math.min(next, rows.length - 1)].focus();
    } else if (event.key === 'Enter' && event.target === field.current && !event.nativeEvent.isComposing) {
      event.preventDefault();
      /* What is on screen still answers the last word, so the first Enter asks the new one. */
      if (search.input.trim() !== query) search.applyImmediate(search.input);
      else if (isMobileSidebar) field.current?.blur();
      else if (query) rows[0]?.click();
    }
  };

  const at = passage ? readPassage(passage.scriptureReference) : null;
  const latest = notes.notes.slice(0, 4);

  return createPortal(
    <div
      className={`h4-settings h4-seek${isMobileSidebar ? ' h4-seek--phone' : ''}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div ref={card} className="h4-seek__card" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKeyDown}>
        <div className="h4-seek__bar" role="search">
          <label className="h4-find">
            <Icon name="magnifying-glass" size={16} aria-hidden />
            <input
              ref={field}
              value={search.input}
              onChange={(event) => search.setInput(event.target.value)}
              placeholder={group ? `Search ${spaceTitle || 'this notebook'} and your own` : 'Search'}
              aria-label="Search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
            {search.input ? (
              <button type="button" className="h4-seek__clear" aria-label="Clear" onClick={() => { search.clear(); field.current?.focus(); }}>
                <Icon name="xmark" size={11} aria-hidden />
              </button>
            ) : null}
          </label>
          <button type="button" className="h4-seek__cancel" onClick={close}>Cancel</button>
        </div>
        {/* A finger on the list wants the list, so the keyboard gets out of its way. */}
        <div className="h4-seek__found" onTouchMove={() => field.current?.blur()}>
          {!query ? (
            <>
              {recents.length ? (
                <section>
                  <header><h2>Recent searches</h2></header>
                  <ul>
                    {recents.map(({ term }) => (
                      <li key={term} className="h4-seek__recent">
                        <button type="button" className="h4-line h4-seek__row" onClick={() => search.applyImmediate(term)}>
                          <span className="h4-seek__lead"><Tile icon="clock-rotate-left" /></span>
                          <span className="h4-line__text"><strong>{term}</strong></span>
                        </button>
                        <button type="button" className="h4-seek__forget" aria-label={`Forget ${term}`} onClick={() => removeRecentSearchTerm(null, term)}>
                          <Icon name="xmark" size={12} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <Group title="Latest notes" items={latest} most={4}>
                {(note) => <Row key={note.id} lead={<Tile icon="note-sticky" />} title={pageTitle(note)} line={formatNoteDate(note.createdAt, now)} onOpen={openPage(note.id)} />}
              </Group>
              <section>
                <ul>
                  <Row
                    lead={<Tile icon="layer-group" />}
                    title="Everything you keep"
                    line="Notes, highlights and resources"
                    onOpen={go(() => void navigate({ to: prototypeHomeRouteTo(), search: { notebook: KEPT } } as any))}
                  />
                </ul>
              </section>
            </>
          ) : (
            <div key={query} className="h4-seek__groups" aria-busy={waiting}>
              {passage && at ? (
                <section>
                  <ul>
                    <Row lead={<Tile icon="book-open" />} title={passage.title} line="Read it" onOpen={read(at.book, at.chapter, passage.scriptureFocusVerse)} />
                  </ul>
                </section>
              ) : null}
              <Group title="Notebooks" items={notebooks} most={4}>
                {(notebook) => (
                  <Row
                    key={notebook.id}
                    lead={<NotebookCover notebook={notebook} small />}
                    title={notebook.title}
                    query={query}
                    line={[notebook.who.label, notebook.line].filter((text) => text !== 'Whenever').join(', ')}
                    onOpen={notebook.target.kind === 'page' ? openPage(notebook.target.noteId) : go(() => openNotebook(notebook))}
                  />
                )}
              </Group>
              <Group title="Notes" items={pages} most={5}>
                {(page) => (
                  <Row key={page.id} lead={face(page)} title={page.title} query={query} line={<>{page.by ? `${page.by}: ` : null}{around(page.text)}</>} onOpen={openPage(page.id, page.space)} />
                )}
              </Group>
              <Group title="Passages you marked" items={marked} most={4}>
                {(mark) => (
                  <Row
                    key={mark.id}
                    lead={<span className="h4-seek__pen" style={{ background: `color-mix(in srgb, var(--study-dock-accent-${mark.accent}) 38%, transparent)` }}><Icon name="highlighter" size={14} aria-hidden /></span>}
                    title={mark.reference ? shown(mark.reference) : mark.from ?? 'In your notes'}
                    query={query}
                    line={around(mark.words)}
                    onOpen={openMark(mark)}
                  />
                )}
              </Group>
              <Group title="Resources" items={resources} most={3}>
                {(item) => (
                  <Row key={item.id} lead={<Tile icon={item.kind === 'file' ? 'file-lines' : 'link'} />} title={item.title} query={query} line={item.sourceSiteName || item.sourceDomain || (item.kind === 'file' ? 'A file' : 'A link')} onOpen={() => followResource(item)} out />
                )}
              </Group>
              <Group title="In the Bible" items={inBible} most={3}>
                {(hit) => (
                  <Row key={`${hit.reference}-${hit.translation}`} lead={<Tile icon="book-open" />} title={shown(hit.reference)} line={<Marked parts={splitVerseSnippet(hit.snippet)} />} onOpen={read(hit.book, hit.chapter, hit.verse)} />
                )}
              </Group>
              {failed ? (
                <div className="h4-empty h4-nothing" role="alert">
                  <h2>Couldn’t search all your notes</h2>
                  <p>Check your connection and try again.</p>
                  <div><button type="button" className="h4-pill" onClick={() => { void own.refetch(); if (group) void theirs.refetch(); }}>Try again</button></div>
                </div>
              ) : waiting && !count ? (
                <div className="h4-bones" role="status" aria-label="Searching"><span /><span /><span /></div>
              ) : !count ? <NothingFound query={query} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
