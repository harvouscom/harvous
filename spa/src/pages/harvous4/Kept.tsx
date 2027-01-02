/** Everything you keep, in one place (canvas page 28, E-hl): notes, highlights and resources. */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug, orderedCanonBooks } from '@/utils/bible-book-chapters';
import { formatNoteDate } from './kept';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useLibrary } from '../../hooks/queries/useLibrary';
import { usePrototypeSpaceStudyThreadHighlights } from '../../hooks/queries/usePrototypeSpaceStudyThreadHighlights';
import { useSpaceNotes } from '../../hooks/queries/useSpace';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { followResource } from '../prototype/library-panel/use-open-resource';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { useHomeNotes } from '../prototype/useHomeNotes';
import Blank from './Blank';
import { byBook, type KeptMark } from './kept';
import { pageTitle } from './open-notebook';
import { readPassage } from './facing';
import { Screen, TopBar } from './Screen';
import { shown } from './starters';

export const KEPT = 'everything';
const KINDS = ['notes', 'highlights', 'resources'] as const;
export type Kind = (typeof KINDS)[number];
const NAME: Record<Kind, string> = { notes: 'Notes', highlights: 'Highlights', resources: 'Resources' };
const AT_FIRST = 60;

export default function Kept({ kind }: { kind: Kind }) {
  const navigate = useNavigate();
  const { openLibraryPanel } = useProtoShell();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const notes = useHomeNotes();
  const highlights = usePrototypeSpaceStudyThreadHighlights(kind === 'highlights' ? homeSpaceId ?? undefined : undefined);
  /* The same list `useHomeNotes` reads, asked for its earlier pages. */
  const pages = useSpaceNotes(homeSpaceId ?? '', 20);
  const library = useLibrary();
  const [find, setFind] = useState('');
  const [most, setMost] = useState(AT_FIRST);
  const wanted = find.trim().toLowerCase();
  /* Looking for a word looks through all of them, not only what has been scrolled to. */
  const deeper = Boolean(wanted) && kind === 'notes' && Boolean(pages.hasNextPage) && !pages.isFetchingNextPage;
  const { fetchNextPage } = pages;
  useEffect(() => {
    if (deeper) void fetchNextPage();
  }, [deeper, fetchNextPage]);
  const has = (...words: (string | null | undefined)[]) => !wanted || words.some((word) => word?.toLowerCase().includes(wanted));
  const now = new Date();

  const groups = useMemo(() => byBook(highlights.data ?? [], orderedCanonBooks()), [highlights.data]);
  const openNote = (id: string) => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(id) } });
  const openMark = (mark: KeptMark) => {
    const passage = readPassage(mark.reference);
    if (passage) {
      void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(passage.book), chapter: String(passage.chapter) }, search: { v: String(passage.from) } });
    } else if (mark.noteId) openNote(mark.noteId);
  };
  const show = (next: Kind) => {
    setFind('');
    void navigate({ to: prototypeHomeRouteTo(), search: { notebook: KEPT, show: next }, replace: true } as any);
  };

  const shownNotes = notes.notes.filter((note) => has(pageTitle(note), note.content));
  const shownGroups = groups.map((group) => ({ ...group, marks: group.marks.filter((mark) => has(mark.words, mark.reference, mark.from, group.title)) })).filter((group) => group.marks.length);
  const items = (library.data?.items ?? []).filter((item) => has(item.title, item.sourceDomain, item.description));
  const waiting = kind === 'notes' ? !notes.ready : kind === 'highlights' ? highlights.isPending : library.isPending;
  const none = kind === 'notes' ? !shownNotes.length : kind === 'highlights' ? !shownGroups.length : !items.length;

  return (
    <Screen>
      <TopBar onHome={() => void navigate({ to: prototypeHomeRouteTo() })} />
      <div className="h4-kept">
        <header>
          <h1>Everything you keep</h1>
          <div className="h4-switch" role="group" aria-label="What to show">
            {KINDS.map((option) => (
              <button key={option} type="button" className="h4-switch__option" aria-pressed={kind === option} onClick={() => show(option)}>{NAME[option]}</button>
            ))}
          </div>
        </header>
        <label className="h4-find">
          <Icon name="magnifying-glass" size={14} aria-hidden />
          <input value={find} onChange={(event) => setFind(event.target.value)} placeholder={`Find in your ${NAME[kind].toLowerCase()}`} aria-label={`Find in your ${NAME[kind].toLowerCase()}`} />
        </label>
        {waiting ? (
          <div className="h4-wait" role="status" aria-label="Opening"><span /><span /><span /></div>
        ) : none ? (
          <Blank
            cover={kind === 'notes' ? 'ink' : kind === 'highlights' ? 'ochre' : 'blue'}
            icon={wanted ? 'magnifying-glass' : kind === 'notes' ? 'pen-to-square' : kind === 'highlights' ? 'highlighter' : 'link'}
            title={wanted ? `Nothing on “${find.trim()}” yet` : kind === 'notes' ? 'Nothing written yet' : kind === 'highlights' ? 'Nothing marked yet' : 'Nothing kept yet'}
            line={wanted ? 'Try another word.' : kind === 'highlights' ? 'Mark a verse while you read, and it stays here.' : kind === 'resources' ? 'Links and files you save stand here.' : 'Your first page shows up here.'}
          />
        ) : kind === 'highlights' ? (
          <div className="h4-kept__books">
            {shownGroups.map((group) => (
              <section key={group.title}>
                <h2>{group.title} <span>{group.marks.length === 1 ? '1 mark' : `${group.marks.length} marks`}</span></h2>
                <ul className="h4-sheet">
                  {group.marks.map((mark) => (
                    <li key={mark.id}>
                      <button type="button" className="h4-mark" onClick={() => openMark(mark)}>
                        <span><mark style={{ background: `color-mix(in srgb, var(--study-dock-accent-${mark.accent}) 38%, transparent)` }}>{mark.words}</mark></span>
                        <span className="h4-mark__from">{mark.reference ? <strong>{shown(mark.reference)}</strong> : null}{mark.from ? <span>In {mark.from}</span> : null}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <ul className="h4-sheet h4-kept__list">
            {kind === 'notes'
              ? shownNotes.slice(0, most).map((note) => (
                  <li key={note.id}>
                    <button type="button" className="h4-line" onClick={() => openNote(note.id)}>
                      <span className="h4-line__icon"><Icon name="note-sticky" size={14} aria-hidden /></span>
                      <span className="h4-line__text"><strong>{pageTitle(note)}</strong><span>{formatNoteDate(note.createdAt, now)}</span></span>
                      <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
                    </button>
                  </li>
                ))
              : items.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="h4-line" onClick={() => followResource(item)}>
                      <span className="h4-line__icon"><Icon name={item.kind === 'file' ? 'file-lines' : 'link'} size={14} aria-hidden /></span>
                      <span className="h4-line__text"><strong>{item.title}</strong><span>{item.sourceSiteName || item.sourceDomain || (item.kind === 'file' ? 'A file' : 'A link')}</span></span>
                      <Icon name="arrow-up-right-from-square" size={11} className="h4-line__more" aria-hidden />
                    </button>
                  </li>
                ))}
          </ul>
        )}
        <div className="h4-kept__do">
          {kind === 'notes' && shownNotes.length > most ? <button type="button" className="h4-pill" onClick={() => setMost(most + AT_FIRST)}>Show more</button> : null}
          {kind === 'notes' && shownNotes.length <= most && pages.hasNextPage ? <button type="button" className="h4-pill" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>Earlier pages</button> : null}
          {kind === 'resources' ? <button type="button" className="h4-pill" onClick={() => openLibraryPanel({ tab: 'resources', drill: null })}>Add a resource</button> : null}
        </div>
      </div>
    </Screen>
  );
}
