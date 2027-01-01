/** Decides whether the Harvous 4 opening belongs on screen, and remembers the answer on the account. */
import { useQuery } from '@tanstack/react-query';
import { useUser } from '@clerk/clerk-react';
import { useEffect, useState } from 'react';
import { markCalloutSeen } from '@/utils/onboarding-state';
import { api } from '../../lib/api';
import { updateOnboardingState } from '../../lib/proto-onboarding-sync';
import { pagesFromNotes, type RecentNote } from '../paper-sign-in/pages';
import { CALLOUT_RETIRED_AT } from './callouts/callout-registry';
import PrototypeWelcome4Sheet from './PrototypeWelcome4Sheet';
import { useOnboardingState } from './useOnboardingState';
import { WELCOME_4_SEEN_KEY, hadHarvousBefore, shouldOpenWelcome4 } from './welcome4-gate';

/** How long to wait for their notes. After that the sample pages are better than no opening. */
const PATIENCE_MS = 2_500;

export default function PrototypeWelcome4({ enabled }: { enabled: boolean }) {
  const { state, hydrated } = useOnboardingState();
  const { user } = useUser();
  const due = shouldOpenWelcome4({
    signedIn: enabled,
    hydrated,
    hadHarvousBefore: hadHarvousBefore(user),
    seen: state.calloutsSeen,
  });

  const notes = useQuery({
    queryKey: ['welcome-4', 'notes'],
    queryFn: () => api.get<RecentNote[]>('/api/notes/recent', { limit: 20 }),
    enabled: due,
    staleTime: Infinity,
    retry: false,
  });
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!due) return undefined;
    const timer = setTimeout(() => setWaited(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [due]);

  /* Chosen once, as it opens, so the pages don't change under the person looking at them. */
  const ready = due && (notes.isFetched || waited);
  const [pages, setPages] = useState<{ own: ReturnType<typeof pagesFromNotes> } | null>(null);
  useEffect(() => {
    if (ready && !pages) setPages({ own: pagesFromNotes(notes.data ?? []) });
  }, [ready, pages, notes.data]);

  if (!due || !pages) return null;
  /* Recorded in the far past so it doesn't start the callouts' quiet day: its own card comes next. */
  return (
    <PrototypeWelcome4Sheet
      own={pages.own}
      email={user?.primaryEmailAddress?.emailAddress ?? ''}
      onDone={() => updateOnboardingState((s) => markCalloutSeen(s, WELCOME_4_SEEN_KEY, CALLOUT_RETIRED_AT))}
    />
  );
}
