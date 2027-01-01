/**
 * What someone sees when a link reaches them, with or without an account (Derek, 2027-01-01, canvas
 * page 26, B): their page with yours beside it, a notebook you can copy, a place in a group, and a
 * link that has ended. Nothing here asks for an account before there is something to keep.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import Icon, { type IconName } from '@/components/react/Icon';
import { useCreateSimpleNote } from '../../hooks/mutations/useCreateSimpleNote';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { writePendingAuthRedirect } from '../../lib/pending-auth-redirect';
import ProtoReadOnlyNotePaper from '../prototype/ProtoReadOnlyNotePaper';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import '../../styles/prototype-editor.css';
import { typedHtml } from './FirstLine';
import { LayerOn } from './Layer';
import { NotebookGlyph, paint } from './Notebook';
import { pageDate } from './page-foot';
import { coverFor, glyphFor } from './shelf';
import ThumbBar, { useKeptDraft } from './ThumbBar';
import './harvous-4.css';

const KEEP = 'harvous-4-keep-after-sign-in';

function useSignIn() {
  const navigate = useNavigate();
  return () => {
    writePendingAuthRedirect(window.location.href);
    void navigate({ to: `/sign-in?redirect_url=${encodeURIComponent(window.location.href)}` as any });
  };
}

/** `notice` is what just happened. The app's own toasts stay quiet on a page a link opens. */
function Ground({ children, bare = false, notice }: { children: ReactNode; bare?: boolean; notice?: string | null }) {
  const { isSignedIn } = useAuth();
  const signIn = useSignIn();
  return (
    <div className="h4 h4-guest">
      <header className="h4-guest__bar">
        <a href={isSignedIn ? '/' : 'https://harvous.com'} className="h4-guest__brand">
          <img src="/favicon.png" alt="" width={30} height={30} />
          <span>Harvous</span>
        </a>
        {isSignedIn ? null : <button type="button" className="h4-pill h4-pill--small" onClick={signIn}>Sign in</button>}
      </header>
      <main className={bare ? 'h4-guest__middle' : undefined}>{children}</main>
      <p className="h4-guest__notice" role="status">{notice || null}</p>
    </div>
  );
}

function Initial({ name }: { name: string }) {
  return <span className="h4-initial" aria-hidden>{name.trim().charAt(0).toUpperCase() || '?'}</span>;
}

function BigCover({ id, title, color }: { id: string; title: string; color?: string | null }) {
  return (
    <span className="h4-cover h4-cover--big" style={paint(coverFor(color, id))} aria-hidden>
      <span className="h4-cover__face"><NotebookGlyph glyph={glyphFor(title, id)} /></span>
    </span>
  );
}

/** Which words are waiting to be kept is remembered in this tab, for the walk through signing in. */
function waiting(token: string): boolean {
  try { return window.sessionStorage.getItem(KEEP) === token; } catch { return false; }
}

export function SharedPage({ token, title, html, noteId, from, at, inNotebook, onCopy, copying, copied, notice }: {
  token: string; title: string; html: string; noteId: string; from: string; at: string | null;
  inNotebook?: string | null;
  onCopy: () => void; copying: boolean; copied: boolean; notice?: string | null;
}) {
  const { isSignedIn } = useAuth();
  const { homeSpaceId, navReady } = usePrototypeHomeSpaceId();
  const signIn = useSignIn();
  const navigate = useNavigate();
  const [text, setText] = useKeptDraft(`harvous-4-beside-${token}`);
  const [kept, setKept] = useState<{ id: string; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const { mutate, isPending } = useCreateSimpleNote();
  const open = (id: string) => void navigate({ to: `/note/${noteParamSlug(id)}` as any });
  const keep = () => {
    if (!text.trim() || isPending) return;
    if (!isSignedIn) {
      try { window.sessionStorage.setItem(KEEP, token); } catch { /* they press Keep again */ }
      signIn();
      return;
    }
    if (!homeSpaceId) return;
    setFailed(false);
    mutate(
      { spaceId: homeSpaceId, title: `On “${title}”`, content: typedHtml(text) },
      {
        onSuccess: (data) => {
          const id = 'note' in data ? data.note?.id : undefined;
          if (id) setKept({ id, text });
          setText('');
        },
        onError: () => setFailed(true),
      },
    );
  };
  /* Back from signing in: what they pressed Keep on is kept, once. */
  const done = useRef(false);
  const ready = Boolean(isSignedIn && navReady && homeSpaceId);
  useEffect(() => {
    if (!ready || done.current || !waiting(token)) return;
    done.current = true;
    try { window.sessionStorage.removeItem(KEEP); } catch { /* nothing to clear */ }
    keep();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, token]);

  const name = inNotebook || 'Their notebook';
  const audience = isSignedIn ? 'Only you can see this' : 'Only you can see this. It stays on this device until you keep it.';
  const copy = (
    <button type="button" className="h4-pill h4-pill--small" disabled={copying || copied} onClick={onCopy}>
      {copied ? 'You have it' : 'Copy this page'}
    </button>
  );
  return (
    <Ground notice={failed ? 'Could not keep that yet. Your words are still here.' : notice}>
      <div className="h4-two">
        <section className="h4-two__half" style={paint(coverFor(null, inNotebook ?? noteId))} aria-label={`${from}'s page`}>
          <p className="h4-two__name"><NotebookGlyph glyph={glyphFor(name, noteId)} /> <span>{name}</span></p>
          <div className="h4-two__page">
            <div className="h4-from">
              <Initial name={from} />
              <span><strong>{from} shared this page with you</strong><span>{pageDate(at, new Date())}</span></span>
            </div>
            <h1>{title}</h1>
            <ProtoReadOnlyNotePaper variant="inset" html={html} displayPills={{ noteId }} />
            <div className="h4-two__copy">{copy}</div>
          </div>
        </section>
        <section className="h4-two__half h4-two__half--yours" style={paint('green')} aria-label="Your page">
          <p className="h4-two__name"><NotebookGlyph glyph="seedling" /> <span>Yours</span></p>
          <div className="h4-two__page">
            <h2>Your page</h2>
            {kept ? (
              <>
                <p className="h4-beside__kept">{kept.text}</p>
                <div className="h4-two__keep"><button type="button" className="h4-pill" onClick={() => open(kept.id)}>Open your page</button></div>
              </>
            ) : (
              <>
                <textarea value={text} rows={9} placeholder="What stands out to you?" aria-label="What stands out to you?" onChange={(event) => setText(event.target.value)} />
                <div className="h4-two__keep">
                  <button type="button" className="h4-go" disabled={!text.trim() || isPending} onClick={keep}>Keep this</button>
                  <p>{audience}</p>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
      <div className="h4-two__thumb">
        <ThumbBar
          ask="What stands out to you?" face={<Initial name="You" />}
          audience={isSignedIn ? 'Only you can see this' : 'On this device until kept'}
          text={text} onText={setText} busy={isPending} onKeep={keep}
          kept={kept ? { text: kept.text, onOpen: () => open(kept.id) } : null}
        />
      </div>
    </Ground>
  );
}

export type SharedNotebookPage = { id: string; title: string; meta: string; html?: string };

export function SharedNotebook({ id, title, line, color, from, fromLine, pages, action, onAction, busy, notice }: {
  id: string; title: string; line?: string | null; color?: string | null; from: string; fromLine: string;
  pages: SharedNotebookPage[]; action: string | null; onAction: () => void; busy: boolean; notice?: string | null;
}) {
  const [reading, setReading] = useState<number | null>(null);
  const at = reading === null ? null : pages[reading];
  const first = pages.findIndex((page) => page.html);
  return (
    <Ground notice={notice}>
      <div className="h4-gift">
        <BigCover id={id} title={title} color={color} />
        <div>
          <div className="h4-from">
            <Initial name={from} />
            <span><strong>{from} shared this notebook with you</strong><span>{fromLine}</span></span>
          </div>
          <h1>{title}</h1>
          {line ? <p className="h4-gift__line">{line}</p> : null}
          <ol className="h4-sheet">
            {pages.map((page, index) => (
              <li key={page.id}>
                <button type="button" className="h4-line" disabled={!page.html} onClick={() => setReading(index)}>
                  <span className="h4-line__icon h4-line__icon--round">{index + 1}</span>
                  <span className="h4-line__text"><strong>{page.title}</strong>{page.meta ? <span>{page.meta}</span> : null}</span>
                  {page.html ? <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden /> : null}
                </button>
              </li>
            ))}
          </ol>
          <div className="h4-gift__do">
            {action ? <button type="button" className="h4-go" disabled={busy} onClick={onAction}>{action}</button> : null}
            {first >= 0 ? <button type="button" className="h4-pill" onClick={() => setReading(first)}>Read page {first + 1}</button> : null}
          </div>
        </div>
      </div>
      {at ? (
        <LayerOn
          phone={window.matchMedia('(max-width: 767px)').matches}
          label={at.title}
          onClose={() => setReading(null)}
          foot={
            reading! + 1 < pages.length
              ? <button type="button" className="h4-go" onClick={() => setReading(reading! + 1)}>Next page</button>
              : <button type="button" className="h4-go" onClick={() => setReading(null)}>Done</button>
          }
        >
          <h2 className="h4-sheet__title">{at.title}</h2>
          <ProtoReadOnlyNotePaper key={at.id} variant="inset" html={at.html ?? ''} displayPills={{ noteId: at.id }} />
        </LayerOn>
      ) : null}
    </Ground>
  );
}

export type InviteRow = { icon: IconName; title: string; line: string };

export function GroupInvite({ id, title, color, line, from, rows, action, onAction, busy, notice }: {
  id: string; title: string; color?: string | null; line: string; from: string; rows: InviteRow[];
  action: string; onAction: () => void; busy: boolean; notice?: string | null;
}) {
  return (
    <Ground notice={notice}>
      <div className="h4-gift">
        <BigCover id={id} title={title} color={color} />
        <div>
          <h1>{from} saved you a place.</h1>
          <p className="h4-gift__line">{line}</p>
          <ul className="h4-sheet">
            {rows.map((row) => (
              <li key={row.title} className="h4-line">
                <span className="h4-line__icon"><Icon name={row.icon} size={14} aria-hidden /></span>
                <span className="h4-line__text"><strong>{row.title}</strong><span>{row.line}</span></span>
              </li>
            ))}
          </ul>
          <div className="h4-gift__do"><button type="button" className="h4-go" disabled={busy} onClick={onAction}>{action}</button></div>
        </div>
      </div>
    </Ground>
  );
}

export function LinkEnded({ what }: { what: 'page' | 'notebook' | 'group' }) {
  const navigate = useNavigate();
  const { isSignedIn } = useAuth();
  return (
    <Ground bare>
      <span className="h4-blank" aria-hidden><Icon name="book-open" size={18} /></span>
      <h1>{what === 'group' ? 'This invitation has ended.' : `This ${what} isn’t shared anymore.`}</h1>
      <p>Ask the person who sent it for a new link.</p>
      {isSignedIn ? <button type="button" className="h4-pill" onClick={() => void navigate({ to: '/' as any })}>Your shelf</button> : null}
    </Ground>
  );
}

export function SharedLoading() {
  return <Ground bare><p role="status">Opening…</p></Ground>;
}
