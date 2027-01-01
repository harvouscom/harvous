/** The pages a link opens, in Harvous 4. Each is `null` in the live build, and its code is not in it. */
import { lazy } from 'react';
import { HARVOUS_4 } from '@/lib/harvous-4';

const load = () => import('./SharedWithYou');
export const Guest = HARVOUS_4
  ? {
      Page: lazy(() => load().then((m) => ({ default: m.SharedPage }))),
      Notebook: lazy(() => load().then((m) => ({ default: m.SharedNotebook }))),
      Invite: lazy(() => load().then((m) => ({ default: m.GroupInvite }))),
      Ended: lazy(() => load().then((m) => ({ default: m.LinkEnded }))),
      Loading: lazy(() => load().then((m) => ({ default: m.SharedLoading }))),
    }
  : null;
