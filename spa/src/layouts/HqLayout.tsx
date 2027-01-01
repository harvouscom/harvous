/**
 * Harvous HQ: the admin as its own app (Derek, 2027-01-01, canvas "What if the admin were its own
 * app?": A, in light gray). It shares the app's sign-in and its data, and nothing of its look:
 * no Harvous toolbar, background, sync or note shortcuts are mounted here.
 *
 * Light only. The look is scoped by a class on <html>, where the design tokens are computed, so
 * the admin's dialogs (drawn on <body>) get it too.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { Outlet, useRouterState } from '@tanstack/react-router';
import { shouldRedirectPrototypeToSignIn } from '@/utils/prototype-shell-auth';
import { useHarvousAdminCheck } from '@/hooks/queries/useVotdPreview';
import { useAdminLive } from '@/hooks/useAdminLive';
import { useAdminInbox } from '@/hooks/queries/useAdminInbox';
import { HqPhoneBar, HqSidebar } from '@/components/react/hq/HqSidebar';
import { ADMIN_GO_TO_EVENT, hqPageName, hqPlaceFor } from '@/components/react/hq/hq-places';
import PrototypeFeedbackToast from '../components/PrototypeFeedbackToast';
import { applyColorSchemePreference, PROTO_ROUTE_CLASS, readColorSchemePreference } from '../lib/prototype-background';
import '@/styles/admin-usage.css';
import '@/styles/hq.css';

const AdminGoTo = lazy(() => import('@/components/react/admin-inbox/AdminGoTo'));
const HQ_CLASS = 'harvous-hq';

export default function HqLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  const admin = useHarvousAdminCheck();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useLayoutEffect(() => {
    const el = document.documentElement;
    el.classList.add(PROTO_ROUTE_CLASS, HQ_CLASS);
    applyColorSchemePreference('light');
    return () => {
      el.classList.remove(PROTO_ROUTE_CLASS, HQ_CLASS);
      applyColorSchemePreference(readColorSchemePreference());
    };
  }, []);

  useEffect(() => {
    const { place, page } = hqPlaceFor(pathname);
    const before = document.title;
    document.title = `${hqPageName(place, page)} · Harvous HQ`;
    return () => {
      document.title = before;
    };
  }, [pathname]);

  useEffect(() => {
    if (!shouldRedirectPrototypeToSignIn(isLoaded, isSignedIn)) return;
    const { pathname: path, search, hash } = window.location;
    window.location.replace(`/sign-in?redirect_url=${encodeURIComponent(`${path}${search}${hash}`)}`);
  }, [isLoaded, isSignedIn]);

  /* Each page sends a person who isn't an admin back to the app; the places wait for a yes. */
  const ready = admin.data?.isAdmin === true;

  return (
    <div className="hq">
      {ready ? <HqPlaces /> : null}
      <main className="hq-main">{isLoaded && isSignedIn ? <Outlet /> : null}</main>
      <PrototypeFeedbackToast />
    </div>
  );
}

function HqPlaces() {
  useAdminLive();
  const inbox = useAdminInbox();
  const { user } = useUser();
  const [goTo, setGoTo] = useState(false);

  useEffect(() => {
    const open = () => setGoTo(true);
    window.addEventListener(ADMIN_GO_TO_EVENT, open);
    return () => window.removeEventListener(ADMIN_GO_TO_EVENT, open);
  }, []);

  const waiting = inbox.counts.all;
  const problems = inbox.counts.system;
  return (
    <>
      <HqSidebar waiting={waiting} problems={problems} name={user?.firstName || 'You'} />
      <HqPhoneBar waiting={waiting} problems={problems} />
      {goTo ? (
        <Suspense fallback={null}>
          <AdminGoTo onClose={() => setGoTo(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
