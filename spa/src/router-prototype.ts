import {
  createRoute,
  redirect,
  lazyRouteComponent,
  type AnyRoute,
} from '@tanstack/react-router';
import {
  isDedicatedPrototypeHost,
  isReservedPrototypeSegment,
  prototypeHomeRouteTo,
  prototypeNoteRouteTo,
} from '@/lib/prototype-path';
import SimplifiedPrototypeLayout from './layouts/SimplifiedPrototypeLayout';
import PrototypeHomePage from './pages/prototype/PrototypeHomePage';
import PrototypeSettingsLayout from './pages/prototype/settings/PrototypeSettingsLayout';
import PrototypeSettingsIndex from './pages/prototype/settings/PrototypeSettingsIndex';
import PrototypeAccountPage from './pages/prototype/settings/PrototypeAccountPage';
import {
  isPrototypeDraftNoteSlug,
  noteParamSlug,
  normalizeNoteIdFromParam,
} from './pages/prototype/proto-route-slugs';
import { toPrototypeSpaceSearchParam } from './utils/prototype-space-api-id';
import { requestFreezeMainForSettings } from './lib/prototype-settings-main-keepalive';
import { prototypeSettingsBibleRouteTo } from './pages/prototype/prototype-settings-bible-route';
import { markPendingComposeSession } from './lib/pending-compose-session';
import { HARVOUS_4 } from '@/lib/harvous-4';
import { sanitizeReadSearch } from './utils/reader-nav';
import {
  legacySpaceNoteRedirectSearch,
  type PrototypeNoteSearch,
} from './router-search';
import { ENTER_SPACE_PARAM } from '@/utils/enter-space-link';

/** Search for Home that puts the reader in `spaceId`; bare id, as `enterSpaceUrl` writes it. */
export function enterSpaceSearch(spaceId: string): Record<string, string> {
  const bare = spaceId.startsWith('space_') ? spaceId.slice('space_'.length) : spaceId;
  return { [ENTER_SPACE_PARAM]: bare };
}

export function buildPrototypeRouteBranch(rootRoute: AnyRoute): AnyRoute[] {
  const onDedicatedHost = isDedicatedPrototypeHost();

  const simplifiedPrototypeRoute = createRoute({
    getParentRoute: () => rootRoute,
    ...(onDedicatedHost ? { id: 'prototype-shell' } : { path: '/prototype' }),
    component: SimplifiedPrototypeLayout,
  });

  const prototypeHomeRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: '/',
    component: PrototypeHomePage,
  });

  const prototypeSearchRedirectRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'search',
    beforeLoad: () => {
      throw redirect({
        to: prototypeHomeRouteTo(),
        replace: true,
      });
    },
  });

  const validatePrototypeNoteSearch = (
    search: Record<string, unknown>,
  ): PrototypeNoteSearch => ({
    studyThread: typeof search.studyThread === 'string' ? search.studyThread : undefined,
    reference: typeof search.reference === 'string' ? search.reference : undefined,
    scriptureRef: typeof search.scriptureRef === 'string' ? search.scriptureRef : undefined,
    scriptureTranslation:
      typeof search.scriptureTranslation === 'string' ? search.scriptureTranslation : undefined,
    highlight: typeof search.highlight === 'string' ? search.highlight : undefined,
    annotate: typeof search.annotate === 'string' ? search.annotate : undefined,
    libItem: typeof search.libItem === 'string' ? search.libItem : undefined,
    dockReq: typeof search.dockReq === 'string' ? search.dockReq : undefined,
    crossRefTarget: typeof search.crossRefTarget === 'string' ? search.crossRefTarget : undefined,
    space:
      typeof search.space === 'string' || typeof search.space === 'number'
        ? toPrototypeSpaceSearchParam(String(search.space))
        : undefined,
  });

  const prototypeLegacySpaceNoteRedirectRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'space/$spaceId/n/$noteId',
    validateSearch: validatePrototypeNoteSearch,
    beforeLoad: ({ params, search }) => {
      throw redirect({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(normalizeNoteIdFromParam(params.noteId)) },
        search: legacySpaceNoteRedirectSearch(search, params.spaceId),
        replace: true,
      });
    },
  });

  const prototypeNoteNestedRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'n/$noteId',
    validateSearch: validatePrototypeNoteSearch,
    beforeLoad: ({ params, search }) => {
      if (isPrototypeDraftNoteSlug(params.noteId) || params.noteId === 'compose') {
        markPendingComposeSession();
        throw redirect({
          to: prototypeHomeRouteTo(),
          replace: true,
        });
      }
      throw redirect({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(normalizeNoteIdFromParam(params.noteId)) },
        search,
        replace: true,
      });
    },
  });

  const prototypeNoteFlatRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: '$noteId',
    validateSearch: validatePrototypeNoteSearch,
    beforeLoad: ({ params }) => {
      const segment = params.noteId;
      if (!isReservedPrototypeSegment(segment)) return;
      if (isPrototypeDraftNoteSlug(segment) || segment === 'compose') {
        markPendingComposeSession();
      }
      throw redirect({
        to: prototypeHomeRouteTo(),
        replace: true,
      });
    },
    component: () => null,
  });

  const prototypeReadRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'read/$book/$chapter',
    validateSearch: (
      search: Record<string, unknown>,
    ): {
      v?: string;
      vEnd?: string;
      at?: string;
      t?: string;
      c?: string;
      ref?: string;
      req?: string;
    } =>
      sanitizeReadSearch({
        v: typeof search.v === 'string' ? search.v : undefined,
        vEnd: typeof search.vEnd === 'string' ? search.vEnd : undefined,
        at: typeof search.at === 'string' ? search.at : undefined,
        t: typeof search.t === 'string' ? search.t : undefined,
        c: typeof search.c === 'string' ? search.c : undefined,
        ref: typeof search.ref === 'string' ? search.ref : undefined,
        req: typeof search.req === 'string' ? search.req : undefined,
      }),
    component: HARVOUS_4
      ? lazyRouteComponent(() => import('./pages/harvous4/Chapter'))
      : lazyRouteComponent(() => import('./pages/prototype/PrototypeReadPage')),
  });

  const prototypeFamilyBibleRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'read/family/$childId/$readingId',
    component: lazyRouteComponent(() => import('./pages/family/ParentFamilyBiblePage')),
  });

  const prototypeReadTodayRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'read/today',
    component: lazyRouteComponent(() => import('./pages/prototype/PrototypeReadTodayPage')),
  });

  const prototypeReviewRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'review',
    beforeLoad: () => {
      throw redirect({ to: prototypeHomeRouteTo(), replace: true });
    },
  });

  const prototypeReviewSessionRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'review/session',
    beforeLoad: () => {
      throw redirect({ to: prototypeHomeRouteTo(), replace: true });
    },
  });

  const prototypeChallengesRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'challenges',
    component: lazyRouteComponent(() => import('./pages/prototype/PrototypeChallengesPage')),
  });

  const prototypeChallengeRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'challenges/$challengeId',
    component: lazyRouteComponent(() => import('./pages/prototype/PrototypeChallengePage')),
  });

  const prototypeLegacySpaceRedirectRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'space/$spaceId',
    beforeLoad: ({ params }) => {
      throw redirect({
        to: prototypeHomeRouteTo(),
        search: enterSpaceSearch(params.spaceId),
        replace: true,
      });
    },
  });

  const prototypeSettingsRoute = createRoute({
    getParentRoute: () => simplifiedPrototypeRoute,
    path: 'settings',
    component: PrototypeSettingsLayout,
    beforeLoad: () => {
      requestFreezeMainForSettings();
    },
  });

  const prototypeSettingsIndexRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: '/',
    component: PrototypeSettingsIndex,
  });

  const prototypeSettingsAccountRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'account',
    component: PrototypeAccountPage,
  });

  const prototypeSettingsBibleRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'bible',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeYourBiblePage')),
  });

  // Translations folded into My Bible (Oct 2026); old links land there.
  const prototypeSettingsTranslationRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'translation',
    beforeLoad: () => {
      throw redirect({ to: prototypeSettingsBibleRouteTo(), replace: true });
    },
  });

  const prototypeSettingsAppearanceRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'appearance',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeAppearancePage')),
  });

  const prototypeSettingsRemindersRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'reminders',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeRemindersPage')),
  });

  const prototypeSettingsReviewExercisesRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'review-exercises',
    component: lazyRouteComponent(
      () => import('./pages/prototype/settings/PrototypeReviewExercisesPage'),
    ),
  });

  const prototypeSettingsSoundsRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'sounds',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeSoundsPage')),
  });

  const prototypeSettingsChurchRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'church',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeChurchPage')),
  });

  const prototypeSettingsFamilyRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'family',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeFamilyPage')),
  });

  const prototypeSettingsLockPinRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'lock-pin',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeLockPinPage')),
  });

  const prototypeSettingsSharingRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'sharing',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeSharingPage')),
  });

  const prototypeSettingsAddonsRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'addons',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeAddonsPage')),
  });

  // Settings › Connector (the Connector, part of Plus). Registered even while the
  // feature is withheld: the page itself answers "not available" for anyone without it.
  const prototypeSettingsConnectorRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'connector',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeConnectorPage')),
  });

  const prototypeSettingsChildAccountsRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'child-accounts',
    validateSearch: (search: Record<string, unknown>): { child?: string; setup?: boolean; pane?: string; open?: boolean } => ({
      ...(typeof search.child === 'string' ? { child: search.child } : {}),
      ...(search.setup === true ? { setup: true } : {}),
      // Where the Harvous 4 family shelf opens a child's page.
      ...(typeof search.pane === 'string' ? { pane: search.pane } : {}),
      ...(search.open === true ? { open: true } : {}),
    }),
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeChildAccountsPage')),
  });

  const prototypeSettingsDataRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'data',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeDataPage')),
  });

  const prototypeSettingsSupportRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'support',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeSupportPage')),
  });

  const prototypeSettingsKeyboardShortcutsRoute = createRoute({
    getParentRoute: () => prototypeSettingsRoute,
    path: 'keyboard-shortcuts',
    component: lazyRouteComponent(() => import('./pages/prototype/settings/PrototypeKeyboardShortcutsPage')),
  });

  /*
   * Harvous HQ, the admin, is its own app at the same addresses: a layout beside the Harvous
   * shell, not inside it, so neither one loads or mounts the other's furniture.
   */
  const hqRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: 'hq-shell',
    component: lazyRouteComponent(() => import('./layouts/HqLayout')),
  });
  /* Typed as the longer one, as the prototypeAdmin*RouteTo helpers are. */
  const adminPath = (onDedicatedHost ? 'admin' : 'prototype/admin') as 'prototype/admin';

  const prototypeAdminHomeRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: adminPath,
    /* The open item is `?item=`, so a link (from Slack, say) opens that exact one. */
    validateSearch: (search: Record<string, unknown>): { item?: string } => (typeof search.item === 'string' ? { item: search.item } : {}),
    component: lazyRouteComponent(() => import('./pages/AdminHomePage')),
  });

  const prototypeAdminUsageRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/usage`,
    component: lazyRouteComponent(() => import('./pages/AdminUsagePage')),
  });

  const prototypeAdminPulseRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/pulse`,
    component: lazyRouteComponent(() => import('./pages/AdminPulsePage')),
  });

  const prototypeAdminReportsRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/reports`,
    component: lazyRouteComponent(() => import('./pages/AdminReportsPage')),
  });

  const prototypeAdminPublishRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/publish`,
    component: lazyRouteComponent(() => import('./pages/AdminPublishPage')),
  });

  const prototypeAdminMaintenanceRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/maintenance`,
    component: lazyRouteComponent(() => import('./pages/AdminMaintenancePage')),
  });

  const prototypeAdminSupportRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/support`,
    component: lazyRouteComponent(() => import('./pages/AdminSupportPage')),
  });

  const prototypeAdminDiscoverRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/discover`,
    component: lazyRouteComponent(() => import('./pages/AdminDiscoverPage')),
  });

  const prototypeAdminVotdRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/votd`,
    component: lazyRouteComponent(() => import('./pages/AdminVotdPage')),
  });

  const prototypeAdminChurchesRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/churches`,
    component: lazyRouteComponent(() => import('./pages/AdminChurchesPage')),
  });

  /* The open person is `?person=`, so Back closes the panel and a link opens it. */
  const prototypeAdminPeopleRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/people`,
    validateSearch: (search: Record<string, unknown>): { person?: string } => (typeof search.person === 'string' ? { person: search.person } : {}),
    component: lazyRouteComponent(() => import('./pages/AdminPeoplePage')),
  });

  const prototypeAdminChurchRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/churches/$churchId`,
    component: lazyRouteComponent(() => import('./pages/AdminChurchesPage')),
  });

  /* The open email is `?email=`, the same way. */
  const prototypeAdminEmailsRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/emails`,
    validateSearch: (search: Record<string, unknown>): { email?: string } => (typeof search.email === 'string' ? { email: search.email } : {}),
    component: lazyRouteComponent(() => import('./pages/AdminEmailsPage')),
  });

  const prototypeAdminFamiliesRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/families`,
    component: lazyRouteComponent(() => import('./pages/AdminFamiliesPage')),
  });

  /* An escalated request's support ticket links here. */
  const prototypeAdminFamilyRoute = createRoute({
    getParentRoute: () => hqRoute,
    path: `${adminPath}/families/$familyId`,
    component: lazyRouteComponent(() => import('./pages/AdminFamiliesPage')),
  });

  const prototypeDevRouteErrorPreviewRoute = import.meta.env.DEV
    ? createRoute({
        getParentRoute: () => simplifiedPrototypeRoute,
        path: '__dev/route-error',
        component: lazyRouteComponent(() => import('./pages/prototype/PrototypeRouteErrorPreviewPage')),
      })
    : null;

  const childNotebookPreviewRoute = import.meta.env.DEV
    ? createRoute({
        getParentRoute: () => simplifiedPrototypeRoute,
        path: '__dev/child-notebook',
        component: lazyRouteComponent(() => import('./pages/prototype/PrototypeChildNotebookPreview')),
      })
    : null;

  const hqBranch = hqRoute.addChildren([
    prototypeAdminHomeRoute,
    prototypeAdminUsageRoute,
    prototypeAdminPulseRoute,
    prototypeAdminReportsRoute,
    prototypeAdminPublishRoute,
    prototypeAdminMaintenanceRoute,
    prototypeAdminSupportRoute,
    prototypeAdminDiscoverRoute,
    prototypeAdminVotdRoute,
    prototypeAdminChurchesRoute,
    prototypeAdminPeopleRoute,
    prototypeAdminChurchRoute,
    prototypeAdminEmailsRoute,
    prototypeAdminFamiliesRoute,
    prototypeAdminFamilyRoute,
  ]);

  const appBranch = simplifiedPrototypeRoute.addChildren([
    ...(childNotebookPreviewRoute ? [childNotebookPreviewRoute] : []),
    prototypeLegacySpaceNoteRedirectRoute,
    prototypeLegacySpaceRedirectRoute,
    prototypeNoteNestedRoute,
    prototypeHomeRoute,
    prototypeSearchRedirectRoute,
    ...(prototypeDevRouteErrorPreviewRoute ? [prototypeDevRouteErrorPreviewRoute] : []),
    prototypeReadTodayRoute,
    prototypeFamilyBibleRoute,
    prototypeReadRoute,
    prototypeReviewSessionRoute,
    prototypeReviewRoute,
    prototypeChallengeRoute,
    prototypeChallengesRoute,
    prototypeNoteFlatRoute,
    prototypeSettingsRoute.addChildren([
      prototypeSettingsIndexRoute,
      prototypeSettingsAccountRoute,
      prototypeSettingsBibleRoute,
      prototypeSettingsTranslationRoute,
      prototypeSettingsAppearanceRoute,
      prototypeSettingsRemindersRoute,
      prototypeSettingsReviewExercisesRoute,
      prototypeSettingsSoundsRoute,
      prototypeSettingsChurchRoute,
      prototypeSettingsFamilyRoute,
      prototypeSettingsLockPinRoute,
      prototypeSettingsSharingRoute,
      prototypeSettingsAddonsRoute,
      prototypeSettingsConnectorRoute,
      prototypeSettingsDataRoute,
      prototypeSettingsChildAccountsRoute,
      prototypeSettingsSupportRoute,
      prototypeSettingsKeyboardShortcutsRoute,
    ]),
  ]);

  return [hqBranch, appBranch];
}
