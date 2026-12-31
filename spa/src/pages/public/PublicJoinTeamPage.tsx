/**
 * `/churches/team/:token` — the page a church's staff invite opens.
 *
 * Wears the church join page's card, since it is the same church saying hello, but does one thing:
 * says who asked, which role is waiting, and lets the person take it. Nothing happens on load, even
 * when signed in; joining a team is pressed on purpose.
 */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useAuth } from '@clerk/clerk-react';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { APIError, api } from '../../lib/api';
import { churchRoleLabel } from '../../lib/church-roles';
import { hasGuestSession } from '../../lib/guest-session';
import { guestSignUpHref, leaveForSignUp } from '../../lib/guest-signup';
import { clearPendingAuthRedirect, writePendingAuthRedirect } from '../../lib/pending-auth-redirect';
import { PublicErrorState, PublicTopBar } from './public-shared';

/** App.tsx's PendingDiscoverToastBridge — generic in everything but its name. */
const PENDING_TOAST_KEY = 'pendingDiscoverToast';

type TeamInvitePreview = {
  church: { name: string; city: string | null; state: string | null };
  role: string;
  inviterFirstName: string | null;
};

export default function PublicJoinTeamPage() {
  const { token } = useParams({ from: '/churches/team/$token' });
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const path = `/api/church/team-invite/${encodeURIComponent(token)}`;

  const preview = useQuery({
    queryKey: ['church-team-invite', token],
    queryFn: () => api.get<TeamInvitePreview>(path),
    // Accepting uses the invite up, so a refetch behind the page would swap it for "no longer active".
    staleTime: Infinity,
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () => api.post<{ alreadyStaff: boolean; churchName: string }>(`${path}/accept`, {}),
  });

  function goToSignUp(toSignIn = false) {
    writePendingAuthRedirect(window.location.href);
    const back = encodeURIComponent(window.location.href);
    if (toSignIn) {
      void navigate({ to: `/sign-in?redirect_url=${back}` as never });
    } else if (hasGuestSession()) {
      leaveForSignUp();
      void navigate({ to: guestSignUpHref() as never });
    } else {
      void navigate({ to: `/sign-up?redirect_url=${back}` as never });
    }
  }

  async function join() {
    setMessage(null);
    try {
      const result = await accept.mutateAsync();
      clearPendingAuthRedirect();
      try {
        sessionStorage.setItem(
          PENDING_TOAST_KEY,
          JSON.stringify({
            message: result.alreadyStaff
              ? `You’re already on the ${result.churchName} team`
              : `You joined the ${result.churchName} team`,
          }),
        );
      } catch {
        /* ignore */
      }
      void navigate({ to: prototypeHomeRouteTo() as never });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not join. Try again in a moment.');
    }
  }

  const data = preview.data;
  const gone = preview.error instanceof APIError && preview.error.status === 410;
  const place = data ? [data.church.city, data.church.state].filter(Boolean).join(', ') : '';

  return (
    <>
      {data ? <title>{`${data.church.name} | Harvous`}</title> : null}
      <div className="public-page">
        <PublicTopBar isSignedIn={Boolean(isSignedIn)} />
        <div className="public-body">
          <div className="public-content">
            {preview.isPending || !isLoaded ? (
              <div className="page-loading" />
            ) : !data ? (
              <PublicErrorState
                title={gone ? 'This invite is no longer active' : 'This invite isn’t working'}
                message={gone ? 'Ask your church for a new one.' : 'Try the link again in a moment.'}
              />
            ) : (
              <>
                <p className="public-creator">
                  {data.inviterFirstName ? `${data.inviterFirstName} invited you` : 'You’re invited'}
                </p>
                <div className="public-card public-join-church">
                  <div className="public-join-church__head">
                    <span className="public-join-church__glyph" aria-hidden>
                      <Icon name="church" size={20} />
                    </span>
                    <div className="public-join-church__head-text">
                      <h1 className="public-card__title">{data.church.name}</h1>
                      {place ? <p className="public-card__meta">{place}</p> : null}
                    </div>
                  </div>
                  <p className="public-join-church__lede">
                    Join the team as {churchRoleLabel(data.role)}. You’ll help share what your church is teaching.
                  </p>
                  <div className="public-join-church__foot">
                    {message ? (
                      <p className="public-join-church__notice public-join-church__notice--error" role="alert">
                        {message}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="public-cta-btn"
                      disabled={accept.isPending}
                      onClick={() => (isSignedIn ? void join() : goToSignUp())}
                    >
                      {!isSignedIn ? 'Create free account' : accept.isPending ? 'Joining…' : 'Join the team'}
                    </button>
                    {!isSignedIn ? (
                      <button type="button" className="public-join-church__text-btn" onClick={() => goToSignUp(true)}>
                        I have an account
                      </button>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
