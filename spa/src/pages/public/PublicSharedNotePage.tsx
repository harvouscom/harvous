import { Suspense, useEffect, useState, useRef } from 'react';
import { haptics } from '@/utils/haptics';
import { useParams, useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { noteUrlForCurrentSurface } from '@/utils/url-helpers';
import { useAuth } from '@clerk/clerk-react';
import { useQueryClient } from '@tanstack/react-query';
import SubtleContentMount from '@/components/react/SubtleContentMount';
import { api } from '../../lib/api';
import { useAddSharedNote } from '../../hooks/mutations/useAddSharedNote';
import ProtoReadOnlyNotePaper from '../prototype/ProtoReadOnlyNotePaper';
import { Guest } from '../harvous4/guest';
import { PublicTopBar, PublicErrorState, PublicSharedCtaBar, PublicSharedFooter } from './public-shared';
import '../../styles/prototype-editor.css';
import '../../styles/public-shared-paper.css';
import { SharedOpening, SharedSky } from './shared-opening';
import { clearPendingAuthRedirect, writePendingAuthRedirect } from '../../lib/pending-auth-redirect';

interface SharedNoteResponse {
  note: {
    id: string;
    title: string;
    content: string;
    noteType: 'default' | 'scripture' | 'resource';
    createdAt: string;
  };
  creator: {
    displayName: string;
    isHarvousOwned?: boolean;
    userColor?: string;
  };
  scriptureMetadata?: {
    reference?: string;
    translation?: string;
  } | null;
  resourceMetadata?: {
    sourceUrl?: string;
    sourceTitle?: string;
    sourceDescription?: string;
    sourceImage?: string;
  } | null;
}

export default function PublicSharedNotePage() {
  const { shareToken } = useParams({ from: '/shared/note/$shareToken' });
  const { isSignedIn } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [data, setData] = useState<SharedNoteResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const addSharedNoteMutation = useAddSharedNote();
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error' | 'info'>('success');
  const [toastVisible, setToastVisible] = useState(false);
  const [alreadyOwned, setAlreadyOwned] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ogCapture =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('ogCapture') === '1';

  useEffect(() => {
    api.get<SharedNoteResponse>(`/api/shared/note/${shareToken}`)
      .then(setData)
      .catch(() => setError('not_found'))
      .finally(() => setIsLoading(false));
  }, [shareToken]);

  useEffect(() => {
    if (!isSignedIn || !data) return;
    try {
      const pendingStr = sessionStorage.getItem('pendingSharedNoteAdd');
      if (pendingStr) {
        const pending = JSON.parse(pendingStr);
        if (pending.shareToken === shareToken && (Date.now() - pending.timestamp) < 600000) {
          sessionStorage.removeItem('pendingSharedNoteAdd');
          void doAdd();
        } else {
          sessionStorage.removeItem('pendingSharedNoteAdd');
        }
      }
    } catch { /* ignore */ }
  }, [isSignedIn, data]);

  function showToast(message: string, type: 'success' | 'error' | 'info', duration = 3000) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(message);
    setToastType(type);
    setToastVisible(true);
    if (duration > 0) {
      toastTimerRef.current = setTimeout(() => setToastVisible(false), duration);
    }
  }

  async function doAdd() {
    try {
      const result = await addSharedNoteMutation.mutateAsync(shareToken);
      if (result.success && result.createdIds?.noteId) {
        haptics.success();
        showToast('Added to your Harvous!', 'success', 0);
        const id = result.createdIds.noteId;
        const path = noteUrlForCurrentSurface(id);
        setTimeout(() => {
          clearPendingAuthRedirect();
          try {
            sessionStorage.removeItem('pendingSharedNoteAdd');
          } catch { /* ignore */ }
          navigate({ to: path as any });
        }, 800);
      }
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.includes('Already in your Harvous') || msg.includes('already')) {
        setAlreadyOwned(true);
        showToast('This note is already in your Harvous', 'info', 0);
      } else {
        showToast('Failed to add note. Please try again.', 'error');
      }
    }
  }

  const handleAddToHarvous = async () => {
    if (!isSignedIn) {
      try {
        sessionStorage.setItem('pendingSharedNoteAdd', JSON.stringify({ shareToken, timestamp: Date.now() }));
      } catch { /* ignore */ }
      writePendingAuthRedirect(window.location.href);
      navigate({ to: `/sign-in?redirect_url=${encodeURIComponent(window.location.href)}` as any });
      return;
    }
    await doAdd();
  };

  const note = data?.note;
  const creator = data?.creator;
  const scriptureMetadata = data?.scriptureMetadata;
  const resourceMetadata = data?.resourceMetadata;

  if (Guest) {
    return (
      <Suspense fallback={null}>
        {note ? <title>{`${note.title || 'Shared page'} | Harvous`}</title> : null}
        {isLoading ? (
          <Guest.Loading />
        ) : error || !note ? (
          <Guest.Ended what="page" />
        ) : (
          <Guest.Page
            token={shareToken}
            noteId={note.id}
            title={note.title || scriptureMetadata?.reference || 'A shared page'}
            html={note.content}
            from={creator?.isHarvousOwned ? 'Harvous' : creator?.displayName || 'A friend'}
            at={note.createdAt}
            onCopy={() => void handleAddToHarvous()}
            copying={addSharedNoteMutation.isPending}
            copied={alreadyOwned}
            notice={toastVisible ? toastMessage : null}
          />
        )}
      </Suspense>
    );
  }

  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const formattedDate = note?.createdAt
    ? (() => { const d = new Date(note.createdAt); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; })()
    : '';

  const resourceUrl = resourceMetadata?.sourceUrl;

  /*
   * The note on the app's own read-only paper, and the page itself scrolls.
   *
   * It used to be the whole editor component (read-only) inside a tilted card that was itself
   * the only scroller, with the button floating over the bottom of it: on a phone the note
   * got a small window between two margins and a gradient, and the last lines sat under the
   * button. Now the paper runs the width of the phone and the body reads like it does in the app.
   * "Add to my Harvous" floats at the bottom of the window while you read and comes to rest
   * across the paper's last edge (it lives inside the page for that, after the paper).
   */
  const ctaBar = note && !error ? (
    <PublicSharedCtaBar
      toast={{ message: toastMessage, type: toastType, visible: toastVisible }}
      alreadyOwned={alreadyOwned}
      pending={addSharedNoteMutation.isPending}
      onAdd={handleAddToHarvous}
      onView={() => {
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        navigate({ to: prototypeHomeRouteTo() });
      }}
    />
  ) : null;

  return (
    <>
      {note && <title>{`${note.title || 'Shared Note'} | Harvous`}</title>}
      <div
        className={`public-page public-page--shared${ogCapture ? ' public-page--og-capture' : ''}`}
      >
        <PublicTopBar isSignedIn={!!isSignedIn} />

        <div className="public-body">
          <SharedSky />
          {isLoading ? (
            <div className="public-content">
              <div className="page-loading" />
            </div>
          ) : (error || !note) ? (
            <div className="public-content">
              <PublicErrorState
                title="This note isn't available"
                message="Hmm, we can't find this note. The link might have expired or the owner made it private."
              />
            </div>
          ) : (
            <SubtleContentMount variant="fade">
              <div className="public-shared">
                <SharedOpening
                  name={creator?.isHarvousOwned ? 'Harvous' : creator?.displayName || 'A Harvous reader'}
                  kind="note"
                  date={formattedDate}
                />

                {/* `.public-paper-stack` is what the OG screenshotter waits for. The leaves
                    only show on wide screens; on a phone the paper is the page. */}
                <div className="public-paper-stack public-shared__stack">
                  <div className="public-paper-stack__leaf public-paper-stack__leaf--back" aria-hidden />
                  <div className="public-paper-stack__leaf public-paper-stack__leaf--mid" aria-hidden />
                  <div className="public-shared__sheet">
                    {resourceUrl ? (
                      <a
                        className="public-shared__resource"
                        href={resourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {resourceMetadata?.sourceImage ? (
                          <img className="public-shared__resource-image" src={resourceMetadata.sourceImage} alt="" />
                        ) : null}
                        <span className="public-shared__resource-text">
                          <span className="public-shared__resource-title">
                            {resourceMetadata?.sourceTitle || resourceUrl}
                          </span>
                          {resourceMetadata?.sourceDescription ? (
                            <span className="public-shared__resource-desc">{resourceMetadata.sourceDescription}</span>
                          ) : null}
                        </span>
                      </a>
                    ) : null}
                    <ProtoReadOnlyNotePaper
                      className="public-shared__paper"
                      title={note.title || null}
                      html={note.content ?? ''}
                      displayPills={{ noteId: note.id, fallbackTranslation: scriptureMetadata?.translation ?? null }}
                    />
                  </div>
                </div>

                {/* The add floats over the reading and comes to rest on the paper's last edge. */}
                {ctaBar}

                <PublicSharedFooter />
              </div>
            </SubtleContentMount>
          )}
        </div>
      </div>
    </>
  );
}
