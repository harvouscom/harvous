/**
 * The page beside the one you write on (Derek, 2027-01-01, canvas pages 20 A and 21 C). It follows your
 * line: the verse in large type, what you wrote about it before, then your group. A thread ties the two.
 * It only finds what shares the passage, and it writes nothing.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUser } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug } from '@/utils/bible-book-chapters';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { useNotesByReference } from '../../hooks/queries/useNotesByReference';
import { usePrototypeBibleChapter } from '../../hooks/queries/usePrototypeBibleChapter';
import { useCreateSimpleNote } from '../../hooks/mutations/useCreateSimpleNote';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { toastError } from '../../lib/error-copy';
import { toast } from '@/utils/toast';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import SharedSpaceMemberAvatar from '../prototype/SharedSpaceMemberAvatar';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { typedHtml } from './FirstLine';
import { NotebookCover } from './Notebook';
import { passageAt, readPassage, threadPath } from './facing';
import Blank from './Blank';
import { pageLines, pageTitle } from './open-notebook';
import { shown } from './starters';
import ThumbBar, { useKeptDraft } from './ThumbBar';
import { useNotebooksOfPage } from './use-notebooks-of-page';

const FOLDED = 'harvous-4-facing-folded';
const OPEN_CLASS = 'harvous-4-facing';
const wide = () => window.matchMedia('(min-width: 1100px)').matches;
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

function useFollowing(noteId: string | null, pinned: boolean) {
  const [at, setAt] = useState<{ line: HTMLElement | null; reference: string | null }>({ line: null, reference: null });
  useEffect(() => {
    if (pinned) return undefined;
    let timer = 0;
    const look = () => {
      const page = document.querySelector<HTMLElement>('.proto-editor-paper .ProseMirror');
      if (!page) return;
      const caret = window.getSelection()?.anchorNode ?? null;
      const next = passageAt(page, caret && page.contains(caret) ? caret : null);
      setAt((was) => (was.line === next.line && was.reference === next.reference ? was : next));
    };
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(look, 220);
    };
    soon();
    const late = window.setTimeout(look, 1400);
    document.addEventListener('selectionchange', soon);
    document.addEventListener('input', soon);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(late);
      document.removeEventListener('selectionchange', soon);
      document.removeEventListener('input', soon);
    };
  }, [noteId, pinned]);
  return at;
}

/** Drawn over both pages, and redrawn as either of them moves. */
function Thread({ line, target }: { line: HTMLElement | null; target: React.RefObject<HTMLElement | null> }) {
  const svg = useRef<SVGSVGElement>(null);
  const [path, setPath] = useState<{ d: string; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const draw = () => {
      const from = line?.isConnected ? line.getBoundingClientRect() : null;
      const to = target.current?.getBoundingClientRect();
      const over = svg.current?.getBoundingClientRect();
      if (!from || !to || !over || !from.height) return setPath(null);
      const start = { x: from.right - over.left + 8, y: from.bottom - over.top - Math.min(14, from.height / 2) };
      const end = { x: to.left - over.left - 8, y: to.top - over.top + to.height / 2 };
      return setPath({ d: threadPath(start, end), x: start.x, y: start.y });
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    soon();
    const scroller = document.querySelector('.proto-editor-scroll');
    scroller?.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    document.addEventListener('input', soon);
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener('scroll', soon);
      window.removeEventListener('resize', soon);
      document.removeEventListener('input', soon);
    };
  }, [line, target]);
  return (
    <svg ref={svg} className="h4-thread" aria-hidden>
      {path ? (
        <>
          <path d={path.d} />
          <circle cx={path.x} cy={path.y} r={4} />
        </>
      ) : null}
    </svg>
  );
}

/** Your own words about someone else's page. */
function Beside({ noteId, title, phone }: { noteId: string; title: string; phone: boolean }) {
  const { user } = useUser();
  const navigate = useNavigate();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { beginPrototypeComposeSession } = useProtoShell();
  const [text, setText] = useKeptDraft(`harvous-4-beside-${noteId}`);
  const [kept, setKept] = useState<{ id: string; text: string } | null>(null);
  const { mutate, isPending } = useCreateSimpleNote();
  const open = (id: string) => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(id) } });
  const keep = () => {
    if (!homeSpaceId || !text.trim() || isPending) return;
    mutate(
      { spaceId: homeSpaceId, title: `On “${title}”`, content: typedHtml(text), linkedFromNoteId: noteId },
      {
        onSuccess: (data) => {
          const id = 'note' in data ? data.note?.id : undefined;
          if (id) setKept({ id, text });
          setText('');
          toast.success('Kept in your notebook');
        },
        onError: (error) => toastError(error, 'Could not keep that yet. Your words are still here.'),
      },
    );
  };
  const face = <SharedSpaceMemberAvatar userId={user?.id ?? ''} displayName={user?.firstName ?? 'You'} firstName={user?.firstName} className="h4-face" />;
  if (phone) {
    return (
      <ThumbBar
        ask="What stands out to you?" face={face} audience="Only you can see this" text={text} onText={setText}
        busy={isPending} onKeep={keep}
        onWhole={() => {
          beginPrototypeComposeSession({ seed: { title: `On “${title}”`, contentHtml: `${typedHtml(text)}<p></p>` } });
          setText('');
          void navigate({ to: '/' as any });
        }}
        kept={kept ? { text: kept.text, onOpen: () => open(kept.id) } : null}
      />
    );
  }
  return (
    <div className="h4-beside">
      <p className="h4-facing__label">Your page</p>
      {kept ? (
        <>
          <p className="h4-beside__kept">{kept.text}</p>
          <button type="button" className="h4-pill" onClick={() => open(kept.id)}>Open your page</button>
        </>
      ) : (
        <>
          <textarea rows={8} value={text} placeholder="What stands out to you?" aria-label="What stands out to you?" onChange={(event) => setText(event.target.value)} />
          <div className="h4-thumb__foot">
            <span>Only you can see this</span>
            <button type="button" className="h4-go" disabled={!text.trim() || isPending} onClick={keep}>Keep this</button>
          </div>
        </>
      )}
    </div>
  );
}

export function Before({ noteId, reference, none = 'This is the first time you have written about it.' }: { noteId: string | null; reference: string; none?: string }) {
  const navigate = useNavigate();
  const { notesById } = useHomeNotes();
  const rows = (useNotesByReference(reference).data?.notes ?? []).filter((note) => note.id !== noteId).slice(0, 4).reverse();
  const [picked, setPicked] = useState<string | null>(null);
  const at = rows.find((row) => row.id === picked) ?? rows[rows.length - 1];
  if (!at) return <p className="h4-facing__quiet">{none}</p>;
  const title = pageTitle(at);
  const words = pageLines(notesById.get(at.id)?.content, title, 3).join(' ');
  return (
    <div className="h4-before">
      <ol>
        {rows.map((row) => (
          <li key={row.id}>
            <BeforeCover noteId={row.id} on={row.id === at.id} label={`${pageTitle(row)}, ${day(row.updatedAt)}`} onPick={() => setPicked(row.id)} />
            <span>{day(row.updatedAt)}</span>
          </li>
        ))}
        <li><span className="h4-before__now" aria-hidden /><span>Now</span></li>
      </ol>
      <button
        type="button" className="h4-before__page"
        onClick={() => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(at.id) } })}
      >
        <strong>{title}</strong>
        {words ? <span>{words}</span> : null}
      </button>
    </div>
  );
}
function BeforeCover({ noteId, on, label, onPick }: { noteId: string; on: boolean; label: string; onPick: () => void }) {
  const { cover } = useNotebooksOfPage(noteId, null);
  return (
    <button type="button" aria-pressed={on} aria-label={label} title={cover.title} onClick={onPick}>
      <NotebookCover notebook={cover} small />
    </button>
  );
}

function Group({ noteId, spaceId, chapter }: { noteId: string | null; spaceId: string; chapter: string }) {
  const navigate = useNavigate();
  const { notes } = useHomeNotes(spaceId);
  const rows = notes.filter((note) => !note.isOwnNote && note.id !== noteId && `${note.title} ${note.content}`.includes(chapter)).slice(0, 3);
  if (!rows.length) return null;
  return (
    <ul className="h4-facing__group">
      {rows.map((note) => (
        <li key={note.id}>
          <button type="button" onClick={() => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(note.id) }, search: (was: object) => was } as any)}>
            <SharedSpaceMemberAvatar userId={note.authorUserId ?? ''} displayName={note.authorDisplayName ?? 'Member'} userColor={note.authorColor} className="h4-face h4-face--line" />
            <span><strong>{note.authorDisplayName ?? 'Member'}</strong> {stripHtmlForListPreview(note.content ?? '', 120) || pageTitle(note)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function FacingPage({ noteId, isOwn, title, spaceId }: {
  noteId: string | null; isOwn: boolean; title: string; spaceId: string | null;
}) {
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const navigate = useNavigate();
  const { isMobileSidebar } = useProtoShell();
  const [room, setRoom] = useState(wide);
  const [folded, setFolded] = useState(() => {
    try { return window.localStorage.getItem(FOLDED) === '1'; } catch { return false; }
  });
  const [pinned, setPinned] = useState(false);
  const top = useRef<HTMLParagraphElement>(null);
  const open = room && !folded;
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1100px)');
    const change = () => setRoom(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.classList.toggle(OPEN_CLASS, open);
    return () => document.documentElement.classList.remove(OPEN_CLASS);
  }, [open]);
  const fold = useCallback((next: boolean) => {
    setFolded(next);
    try { window.localStorage.setItem(FOLDED, next ? '1' : '0'); } catch { /* this visit only */ }
  }, []);
  const { line, reference } = useFollowing(noteId, pinned);
  const passage = readPassage(reference);
  const chapter = usePrototypeBibleChapter(open ? passage?.book : undefined, passage?.chapter, getEffectiveDefaultTranslation());
  const verses = chapter.data?.verses.filter((verse) => passage && verse.number >= passage.from && verse.number <= passage.to) ?? [];

  if (isMobileSidebar) return noteId && !isOwn ? <Beside key={noteId} noteId={noteId} title={title} phone /> : null;
  if (!room) return null;
  if (folded) {
    return (
      <button type="button" className="h4-fold h4-fold--closed" aria-label="Open the facing page" title="Open the facing page" onClick={() => fold(false)}>
        <Icon name="caret-left" size={12} aria-hidden />
      </button>
    );
  }
  return (
    <>
      <aside className="h4-facing" aria-label="What goes with your page">
        <button type="button" className="h4-fold" aria-label="Fold it away" title="Fold it away" onClick={() => fold(true)}>
          <Icon name="caret-right" size={12} aria-hidden />
        </button>
        {noteId && !isOwn ? <Beside key={noteId} noteId={noteId} title={title} phone={false} /> : null}
        {passage ? (
          <>
            <div className="h4-facing__top">
              <p className="h4-facing__label" ref={top}>{shown(passage.reference)}</p>
              <button type="button" className="h4-facing__tool" aria-pressed={pinned} aria-label="Keep this here" title="Keep this here" onClick={() => setPinned(!pinned)}>
                <Icon name="thumbtack" size={14} aria-hidden />
              </button>
              <button
                type="button" className="h4-facing__tool" aria-label="Read the chapter" title="Read the chapter"
                onClick={() => void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(passage.book), chapter: String(passage.chapter) } })}
              >
                <Icon name="book-open" size={14} aria-hidden />
              </button>
            </div>
            <p className="h4-facing__verse">{verses.slice(0, 4).map((verse) => verse.text.trim()).join(' ') || (chapter.isPending ? ' ' : 'This passage did not load.')}</p>
            <Before key={passage.reference} noteId={noteId} reference={passage.reference} />
            {spaceId && spaceId !== homeSpaceId ? <Group noteId={noteId} spaceId={spaceId} chapter={`${passage.book} ${passage.chapter}`} /> : null}
          </>
        ) : isOwn || !noteId ? (
          <Blank icon="book-open" title="Type a passage, like Romans 8:16" line="It opens on this page, with what you wrote about it before." />
        ) : null}
      </aside>
      {passage && (isOwn || !noteId) ? <Thread line={line} target={top} /> : null}
    </>
  );
}
