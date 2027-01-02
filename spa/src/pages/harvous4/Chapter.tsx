/**
 * The Bible as a place for what you wrote and marked (Derek, 2027-01-01, canvas pages 4 and 5): your
 * verses, or a map of the chapter, with the whole chapter one tap away in the reader you already know.
 * On a wide screen the verse you tap opens on the facing page.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { adjacentChapter, bookChapterCount, bookFromSlug, bookSlug, orderedCanonBooks } from '@/utils/bible-book-chapters';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { useMyBibleTranslation } from '../../hooks/useMyBibleTranslation';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { usePrototypeBibleChapter, type BibleChapterVerse } from '../../hooks/queries/usePrototypeBibleChapter';
import { usePrototypeChapterHighlights } from '../../hooks/queries/usePrototypeChapterHighlights';
import { usePrototypeChapterNotes, type ChapterNoteAnchor } from '../../hooks/queries/usePrototypeChapterNotes';
import { usePrototypeSpaceScriptureIndex } from '../../hooks/queries/usePrototypeSpaceScriptureIndex';
import { useReadingHistory } from '../../hooks/queries/useReadingHistory';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { buildScripturePillWithQuoteHtml } from '../../lib/votd-scripture-pill-html';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { marksByVerse, pieces, setChapterView, useChapterView, type ChapterView, type VerseMarks } from './chapter';
import { Before } from './FacingPage';
import Layer from './Layer';
import { paint } from './Notebook';
import { Screen, TopBar } from './Screen';
import { useNotebooksOfPage } from './use-notebooks-of-page';

const Reader = lazy(() => import('../prototype/PrototypeReadPage'));
const EMPTY: VerseMarks = { accent: null, excerpts: [], notes: [] };
const mark = (accent: string | null) => (accent ? { background: `color-mix(in srgb, var(--study-dock-accent-${accent}) 38%, transparent)` } : undefined);

/** In the reader, the way back to what is yours stands in the bar. */
function BackToYours() {
  const [bar, setBar] = useState<Element | null>(null);
  useEffect(() => {
    const look = () => setBar(document.querySelector('.h4-shell-bar .h4-bar__end'));
    look();
    const late = window.setTimeout(look, 600);
    return () => window.clearTimeout(late);
  }, []);
  return bar
    ? createPortal(
        <button type="button" className="h4-search h4-yours" onClick={() => setChapterView('yours')}>
          <Icon name="bookmark" size={13} aria-hidden />
          <span>Yours</span>
        </button>,
        bar,
      )
    : null;
}

function Words({ verse, marks }: { verse: BibleChapterVerse; marks: VerseMarks }) {
  return (
    <span style={mark(marks.accent)} className={marks.accent ? 'h4-verse__marked' : undefined}>
      {marks.accent || !marks.excerpts.length
        ? verse.text
        : pieces(verse.text, marks.excerpts).map((piece, i) => <span key={i} style={mark(piece.accent)}>{piece.text}</span>)}
    </span>
  );
}

function NoteRow({ note }: { note: ChapterNoteAnchor }) {
  const navigate = useNavigate();
  const { cover } = useNotebooksOfPage(note.noteId, null);
  return (
    <button
      type="button" className="h4-line"
      onClick={() => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(note.noteId) } })}
    >
      <span className="h4-line__icon"><Icon name="note-sticky" size={14} aria-hidden /></span>
      <span className="h4-line__text"><strong>{note.title || 'A page'}</strong><span>In {cover.title}</span></span>
      <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
    </button>
  );
}
const Notes = ({ notes }: { notes: ChapterNoteAnchor[] }) =>
  notes.length ? <ul className="h4-verse__notes">{notes.map((note) => <li key={note.noteId}><NoteRow note={note} /></li>)}</ul> : null;

function Picker({ book, onClose, onPick }: { book: string; onClose: () => void; onPick: (book: string, chapter: number) => void }) {
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const index = usePrototypeSpaceScriptureIndex(homeSpaceId ?? undefined).data ?? [];
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<string | null>(book);
  const written = new Map(index.map((row) => [row.title, row.noteCount]));
  const wanted = find.trim().toLowerCase();
  const books = orderedCanonBooks(getEffectiveDefaultTranslation()).filter((name) => name.toLowerCase().includes(wanted));
  return (
    <Layer label="Choose a chapter" onClose={onClose}>
      <label className="h4-find">
        <Icon name="magnifying-glass" size={14} aria-hidden />
        <input value={find} onChange={(event) => setFind(event.target.value)} placeholder="Find a book" aria-label="Find a book" />
      </label>
      <ul className="h4-books">
        {books.map((name) => {
          const isOpen = open === name || books.length === 1;
          return (
            <li key={name} ref={name === book && !wanted ? (row) => row?.scrollIntoView({ block: 'start' }) : undefined}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : name)}>
                <span>{name}</span>
                {written.get(name) ? <small>{written.get(name) === 1 ? '1 page' : `${written.get(name)} pages`}</small> : null}
              </button>
              {isOpen ? (
                <div className="h4-books__chapters">
                  {Array.from({ length: bookChapterCount(name) ?? 1 }, (_, i) => (
                    <button key={i} type="button" aria-label={`${name} ${i + 1}`} onClick={() => onPick(name, i + 1)}>{i + 1}</button>
                  ))}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Layer>
  );
}

function ChapterScreen({ view, book, chapter, at }: { view: 'yours' | 'map'; book: string; chapter: number; at: number | null }) {
  const navigate = useNavigate();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { beginPrototypeComposeSession } = useProtoShell();
  const myBible = useMyBibleTranslation();
  const translation = myBible ?? getEffectiveDefaultTranslation().toUpperCase();
  const text = usePrototypeBibleChapter(book, chapter, translation);
  const verses = useMemo(() => text.data?.verses ?? [], [text.data]);
  const last = verses.length ? verses[verses.length - 1].number : 176;
  const highlights = usePrototypeChapterHighlights(book, chapter, translation).data;
  const anchors = usePrototypeChapterNotes(book, chapter, homeSpaceId).data;
  const marks = useMemo(() => marksByVerse(highlights ?? [], anchors ?? [], last), [highlights, anchors, last]);
  const reads = (useReadingHistory().data?.chapters ?? []).filter((row) => row.book === book && row.chapter === chapter);
  const mine = verses.filter((verse) => marks.has(verse.number));
  const [tapped, setTapped] = useState<number | null>(at);
  const [picking, setPicking] = useState(false);
  const on = tapped ?? mine[0]?.number ?? null;
  const verse = verses.find((row) => row.number === on) ?? null;
  const ready = !text.isPending && highlights !== undefined && anchors !== undefined;

  const go = (toBook: string, toChapter: number) => {
    setPicking(false);
    void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(toBook), chapter: String(toChapter) }, search: {} });
  };
  const write = () => {
    const reference = verse ? `${book} ${chapter}:${verse.number}` : `${book} ${chapter}`;
    beginPrototypeComposeSession({
      targetSpaceId: homeSpaceId ?? undefined,
      seed: { contentHtml: buildScripturePillWithQuoteHtml(reference, translation, verse ? { reference, text: verse.text, accent: null } : null) },
    });
    void navigate({ to: prototypeHomeRouteTo() });
  };
  const step = (by: 1 | -1) => adjacentChapter(book, chapter, by);
  const before = step(-1);
  const after = step(1);
  const lastRead = reads.map((row) => row.lastReadAt ?? row.createdAt).sort().pop();

  const detail = verse ? (
    <>
      <p className="h4-facing__label">{book} {chapter}:{verse.number}</p>
      <p className="h4-verse h4-verse--large"><Words verse={verse} marks={marks.get(verse.number) ?? EMPTY} /></p>
      <Notes notes={marks.get(verse.number)?.notes ?? []} />
    </>
  ) : null;

  return (
    <Screen>
      <TopBar here="reader" onHome={() => void navigate({ to: prototypeHomeRouteTo() })} />
      <div className="h4-two h4-bible">
        <section className="h4-two__half" style={paint('ink')} aria-label={`${book} ${chapter}`}>
          <p className="h4-two__name"><Icon name="book-open" size={15} aria-hidden /> <span>Your Bible</span></p>
          <div className="h4-two__page">
            <div className="h4-bible__head">
              <button type="button" className="h4-bible__name" aria-haspopup="dialog" onClick={() => setPicking(true)}>
                <h1>{book} {chapter}</h1>
                <Icon name="caret-down" size={11} aria-hidden />
              </button>
              <div className="h4-switch" role="group" aria-label="What to show">
                {(['yours', 'map'] as const).map((option) => (
                  <button key={option} type="button" className="h4-switch__option" aria-pressed={view === option} onClick={() => setChapterView(option)}>
                    {option === 'yours' ? 'Yours' : 'Map'}
                  </button>
                ))}
              </div>
            </div>
            {lastRead ? (
              <p className="h4-bible__been">You read this {new Date(lastRead).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            ) : null}

            {!ready ? (
              <div className="h4-bones" role="status" aria-label="Opening the chapter"><span /><span /><span /></div>
            ) : !verses.length ? (
              <p className="h4-bible__quiet">{book} {chapter} isn’t in the {translation}.</p>
            ) : view === 'map' ? (
              <>
                <div className="h4-map">
                  {verses.map(({ number }) => {
                    const have = marks.get(number);
                    return (
                      <button
                        key={number} type="button" aria-pressed={number === on}
                        className={have ? 'h4-map__yours' : undefined}
                        aria-label={`Verse ${number}${have?.notes.length ? ', you wrote about it' : have ? ', marked' : ''}`}
                        style={mark(have?.accent ?? have?.excerpts[0]?.accent ?? null)}
                        onClick={() => setTapped(number)}
                      >
                        {number}
                        {have?.notes.length ? <span className="h4-map__dot" aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
                <div className="h4-bible__here">{detail ?? <p className="h4-bible__quiet">Tap a verse to read it.</p>}</div>
              </>
            ) : mine.length ? (
              <ol className="h4-mine">
                {mine.map((row) => {
                  const have = marks.get(row.number)!;
                  return (
                    <li key={row.number}>
                      <button type="button" className="h4-verse" aria-pressed={row.number === on} onClick={() => setTapped(row.number)}>
                        <sup>{row.number}</sup><Words verse={row} marks={have} />
                      </button>
                      <div className="h4-bible__here"><Notes notes={have.notes.filter((note) => note.verse === row.number)} /></div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="h4-empty">
                <Icon name="book-open" size={20} aria-hidden />
                <h2>Nothing of yours in {book} {chapter} yet</h2>
                <p>Mark a verse or write about one, and it shows here.</p>
                <button type="button" className="h4-go" onClick={() => setChapterView('whole')}>Read it here</button>
              </div>
            )}

            <footer className="h4-bible__foot">
              <button type="button" className="h4-line" onClick={() => setChapterView('whole')}>
                <span className="h4-line__icon"><Icon name="book-open" size={14} aria-hidden /></span>
                <span className="h4-line__text"><strong>Read the whole chapter</strong><span>Here, in the {translation}</span></span>
                <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
              </button>
              <nav aria-label="Chapters">
                {before ? <button type="button" onClick={() => go(before.book, before.chapter)}>{before.book} {before.chapter}</button> : <span />}
                {after ? <button type="button" onClick={() => go(after.book, after.chapter)}>{after.book} {after.chapter}</button> : null}
              </nav>
            </footer>
          </div>
        </section>
        <section className="h4-two__half h4-two__half--yours" style={paint('green')} aria-label="What you wrote">
          <p className="h4-two__name"><Icon name="pen-to-square" size={15} aria-hidden /> <span>What you wrote</span></p>
          <div className="h4-two__page">
            {detail ?? <p className="h4-facing__quiet h4-facing__quiet--middle">Tap a verse, and what you wrote about it opens here.</p>}
            {verse ? <Before key={verse.number} noteId={null} reference={`${book} ${chapter}:${verse.number}`} /> : null}
            <div className="h4-two__keep"><button type="button" className="h4-go" onClick={write}>Write a note</button></div>
          </div>
        </section>
      </div>
      {picking ? <Picker book={book} onClose={() => setPicking(false)} onPick={go} /> : null}
    </Screen>
  );
}

export default function Chapter() {
  const params = useParams({ strict: false }) as { book?: string; chapter?: string };
  const search = useSearch({ strict: false }) as { v?: string; vEnd?: string; t?: string; c?: string; ref?: string; req?: string };
  const view: ChapterView = useChapterView();
  const raw = decodeURIComponent(params.book ?? '');
  const book = bookFromSlug(raw) ?? raw;
  const chapter = Number.parseInt(params.chapter ?? '', 10);
  // A link to a particular reading (a shared translation, two side by side, a family's request) is the reader's.
  const asked = Boolean(search.t || search.c || search.ref || search.req);
  if (view === 'whole' || asked || !Number.isFinite(chapter)) {
    return <Suspense fallback={null}><Reader />{asked ? null : <BackToYours />}</Suspense>;
  }
  const verse = search.v ? Number.parseInt(search.v, 10) : null;
  return <ChapterScreen key={`${book}-${chapter}-${verse}`} view={view} book={book} chapter={chapter} at={verse} />;
}
