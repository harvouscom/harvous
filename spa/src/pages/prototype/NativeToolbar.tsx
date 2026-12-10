/**
 * Detail-column toolbar — mirrors macOS Harvous detail toolbar.
 *
 * Desktop detail:  [show sidebar when collapsed] [Activity|Note|Read] · library chip · find/share/more · inspector · account
 * Mobile unified: [sidebar toggle] [Activity|Note|Read] · library chip · …
 *
 * The center used to hold a folder chip that appeared only on notes you could organize.
 * It now holds the Library chip, which renders on every mode and opens the browse panel —
 * the surface that took over from the sidebar. See `PrototypeLibraryChip`.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolbarAnchoredPopover } from '../../hooks/useToolbarAnchoredPopover';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { SHELL_SWITCH_STATE, useInAppBackTarget } from '../../lib/in-app-back';
import { toast } from '@/utils/toast';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { isHarvous4Preview } from '../../lib/harvous4-preview';
import { playSound } from '@/utils/sounds';
import ShellModeSegmented from './ShellModeSegmented';
import { useNote } from '../../hooks/queries/useNote';
import { useForeignSharedNote } from '../../hooks/useForeignSharedNote';
import { normalizeNoteIdFromParam, isPrototypeDraftNoteSlug } from './proto-route-slugs';
import {
  resolveVisibleComposeTarget,
  useProtoShell,
} from '../../layouts/proto-shell-context';
import { resolvePrototypeToolbarNoteId } from '@/utils/prototype-compose-url';
import AccountMenu from './AccountMenu';
import {
  PROTO_SEG_GLYPH_SIZE,
  PROTO_SEG_ICON_SIZE,
  PROTO_TOOLBAR_ORB_ICON_SIZE,
} from './proto-toolbar-tokens';
import { useHarvousIdentity } from '../../hooks/useHarvousIdentity';
import ProtoHouseIcon from './ProtoHouseIcon';
import PrototypeOnboardingPopover from './PrototypeOnboardingPopover';
import { useOnboardingState } from './useOnboardingState';
import { shownOnboardingProgress } from './onboarding-visible-steps';
import { offerGuestAccount } from '../../lib/guest-gate';
import PrototypeSharePopover from './PrototypeSharePopover';
import PrototypeFindInNotePopover from './PrototypeFindInNotePopover';
import PrototypeLibraryChip from './PrototypeLibraryChip';
import PrototypeSyncStatusButton from './PrototypeSyncStatusButton';
import { LIBRARY_CHIP_OPENING_VIEW } from './library-panel/library-panel-view';
import {
  clearLibraryChipRect,
  publishLibraryChipRect,
} from './library-panel/library-chip-rect';
import { useActiveSpace } from '../../hooks/useActiveSpace';
import SpaceSwitcherMenu from './SpaceSwitcherMenu';
import { SpaceSwitcherTriggerIcon } from './SpaceSwitcherTriggerIcon';
import PrototypeToolbarShortcutItem from './PrototypeToolbarShortcutItem';
import PrototypeNoteMoreMenu from './PrototypeNoteMoreMenu';
import SplitColumnToggleIcon from './SplitColumnToggleIcon';
import { usePrototypeShiftHints } from '../../hooks/usePrototypeShiftHints';
import {
  isPrototypeAdminPath,
  isPrototypeHomePath,
  isPrototypeNotePath,
  matchPrototypeNoteId,
  prototypeHomeRouteTo,
} from '@/lib/prototype-path';
import { useShellModeNav } from '../../hooks/useShellModeNav';
import { prototypeToolbarNoteDetailsAvailable } from './prototype-toolbar-note-details';
import {
  canOrganizeSharedSpaceNote,
  canPinSharedSpaceItem,
  isMinistryBroadcastSpace,
} from '../../lib/shared-space-capabilities';
import { useNavigationSharedSpaceAccess } from '../../hooks/queries/useNavigation';
import { useSpaceSwitcherUnseen } from './use-space-switcher-unseen';
import { canComposeInSpace } from '../../lib/shared-space-capabilities';

export type NativeToolbarVariant = 'detail' | 'unified';

function normalizeToolbarSpaceId(spaceId: string | null | undefined): string | null {
  const trimmed = spaceId?.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('space_') ? trimmed : `space_${trimmed}`;
}

/**
 * The shared space this note is being read *in*, or null for a plain My Home read.
 *
 * Intersection, never fallback: a space only becomes the note's context when the
 * note actually has a live association with it. Falling back to whatever the
 * switcher held meant opening a My Home note and switching spaces silently
 * re-contexted it — which hid the Share button (shared contexts set canShare
 * false), offered "Remove from this space", and 404'd on organize.
 *
 * Fails closed while `noteSharedSpaceIds` is undefined: callers gate on
 * `contextualAccessKnown` and must not act on an unresolved context.
 */
export function resolveNativeToolbarSharedContextId(options: {
  /** `?space=` when present, else the active space from the switcher. */
  activeSpaceId?: string | null;
  /** `note.spaces[].id`. `undefined` = associations not loaded yet. */
  noteSharedSpaceIds?: string[] | undefined;
  homeSpaceId?: string | null;
}): string | null {
  const active = normalizeToolbarSpaceId(options.activeSpaceId);
  const home = normalizeToolbarSpaceId(options.homeSpaceId);
  /*
   * `!home` matters as much as `active === home`.
   *
   * Home is resolved from navigation, which lands after the first paint. Until it does,
   * `active === home` can never be true — so a My Home note fell through, matched its own
   * space in `note.spaces`, and was reported as a *shared* context. Capabilities then failed
   * closed, and the folder chip and Share button both disappeared for as long as nav took.
   * That is the transient half of "folder info, more options and share don't load".
   *
   * Reading an unknown home as "personal" is the safe direction: a note that really is
   * foreign-shared is caught separately by `readOnlyForeignNote`, which Share is also gated
   * on, so this cannot expose Share on someone else's note.
   */
  if (!active || !home || active === home) return null;
  if (!options.noteSharedSpaceIds) return null;
  const associated = options.noteSharedSpaceIds.some(
    (id) => normalizeToolbarSpaceId(id) === active,
  );
  return associated ? active : null;
}

export function resolveNativeToolbarContextCapabilities(options: {
  hasSharedContext: boolean;
  contextualAccessKnown: boolean;
  isOwnNote: boolean;
  isSpaceOwner: boolean;
  /** A guest's note exists only in their browser — there is nothing to hand anyone. */
  isGuest?: boolean;
}) {
  /*
   * Sharing is the one capability a guest cannot be offered an account for.
   *
   * Everywhere else the answer is "this needs an account", because the feature is waiting on
   * the other side of one. Here there is no note on any server to publish, no token to mint
   * and no URL that could resolve — so the control is removed rather than explained. The rest
   * of the row is untouched: organizing and pinning a local note are still coherent.
   */
  if (options.isGuest) {
    return {
      canOrganize: true,
      /* Pinning is a column on a row the server owns, and there is no local stand-in for
         it — the menu item 401'd. Organizing a local note is still coherent. */
      canPin: false,
      canRemove: false,
      canShare: false,
    };
  }
  if (!options.hasSharedContext) {
    return {
      canOrganize: true,
      canPin: true,
      canRemove: false,
      canShare: true,
    };
  }
  if (!options.contextualAccessKnown) {
    return {
      canOrganize: false,
      canPin: false,
      canRemove: false,
      canShare: false,
    };
  }
  return {
    canOrganize: canOrganizeSharedSpaceNote({
      isOwnNote: options.isOwnNote,
      isSpaceOwner: options.isSpaceOwner,
    }),
    canPin: canPinSharedSpaceItem({ isSpaceOwner: options.isSpaceOwner }),
    canRemove: options.isOwnNote || options.isSpaceOwner,
    canShare: false,
  };
}

const PrototypeNoteHistorySheet = lazy(() => import('./PrototypeNoteHistorySheet'));

export default function NativeToolbar({ variant = 'detail' }: { variant?: NativeToolbarVariant }) {
  const navigate = useNavigate();
  // Select primitives only — object literals from `select` cause max-update-depth loops.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const backTarget = useInAppBackTarget(pathname);
  const spaceSearchParam = useRouterState({
    select: (s) => {
      const search = s.location.search as Record<string, unknown>;
      if (typeof search.space === 'string' || typeof search.space === 'number') {
        return String(search.space);
      }
      return undefined;
    },
  });
  const contextSpaceId = normalizeToolbarSpaceId(spaceSearchParam) ?? undefined;

  const findButtonRef = useRef<HTMLButtonElement | null>(null);
  const overflowMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const shareButtonRef = useRef<HTMLButtonElement | null>(null);
  const findPopover = useToolbarAnchoredPopover();
  const onboardingPopover = useToolbarAnchoredPopover();
  /* Declared up here because the toolbar's capabilities are computed below and one of them
     (sharing) depends on it. */
  const { isGuest, userId: identityUserId } = useHarvousIdentity();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyNoteId, setHistoryNoteId] = useState<string | null>(null);
  const onboarding = useOnboardingState();
  const onboardingButtonRef = useRef<HTMLButtonElement | null>(null);
  const sharePopover = useToolbarAnchoredPopover();
  const { homeSpaceId } = usePrototypeHomeSpaceId();

  const {
    composePersistedNoteId,
    composeDraftActive,
    beginPrototypeComposeSession,
    isMobileSidebar,
    drawerOpen,
    toggleDrawer,
    toggleDesktopSidebar,
    desktopSidebarCollapsed,
    sidebarExiting,
    inspectorOpen,
    inspectorExiting,
    toggleInspector,
    closeInspector,
    closeDrawer,
    ensureSidebarExpanded,
    activeSpaceId,
    sidebarLayer,
    sidebarListSpaceScope,
    activeChurchOrgId,
    libraryPanelView,
    libraryPanelExiting,
    openLibraryPanel,
    hideSidebar,
  } = useProtoShell();

  const isUnified = variant === 'unified';
  const noteSlugFromPath = matchPrototypeNoteId(pathname);
  const isDraftNoteRoute =
    composeDraftActive ||
    (noteSlugFromPath != null && isPrototypeDraftNoteSlug(noteSlugFromPath));
  const toolbarNoteId = resolvePrototypeToolbarNoteId(
    composePersistedNoteId,
    noteSlugFromPath,
    isDraftNoteRoute,
    normalizeNoteIdFromParam,
  );
  const isOnNotePage =
    isPrototypeNotePath(pathname) || (composeDraftActive && isPrototypeHomePath(pathname));

  const { data: toolbarNote, isLoading: toolbarNoteLoading } = useNote(
    toolbarNoteId ?? '',
    contextSpaceId,
  );
  const { readOnlyInSharedSpace } = useForeignSharedNote(
    toolbarNoteId,
    contextSpaceId,
  );

  const readOnlyForeignNote = readOnlyInSharedSpace;
  const visibleComposeTarget = resolveVisibleComposeTarget({
    homeSpaceId,
    activeSpaceId,
    sidebarLayer,
    sidebarListSpaceScope,
  });
  const noteSharedSpaceIds = toolbarNote?.spaces?.map((space) => space.id);
  const currentSharedSpaceId = resolveNativeToolbarSharedContextId({
    // `?space=` wins while it's on the URL (deep links, back-nav); otherwise the
    // switcher says where we are. Either way the note's own associations decide
    // whether that space is actually this note's context.
    activeSpaceId: contextSpaceId ?? activeSpaceId,
    noteSharedSpaceIds,
    homeSpaceId,
  });
  const { access: contextualSpaceAccess } = useNavigationSharedSpaceAccess(currentSharedSpaceId);
  const contextualAccessKnown = !currentSharedSpaceId || contextualSpaceAccess !== null;
  const isContextSpaceOwner = contextualSpaceAccess?.isOwner === true;
  const isSharedContext = currentSharedSpaceId !== null;
  const noteSpaceId = currentSharedSpaceId ?? homeSpaceId;
  // History is author-only on the server; a PIN-locked note has nothing the web can preview.
  const canShowHistory =
    !isGuest &&
    !isDraftNoteRoute &&
    Boolean(toolbarNoteId) &&
    Boolean(identityUserId) &&
    toolbarNote?.userId === identityUserId &&
    !toolbarNote?.contentEncrypted;

  /*
    Lock lives in the ⋯ menu, for the author's own plain notes only. Not offered while the
    note sits in any shared space: the server refuses (LOCKED_NOTE_IN_SHARED_SPACE), and a
    note other people can read is not one a PIN can hide.
  */
  const noteLocked = toolbarNote?.contentEncrypted === true;
  /*
    Decided from what is already known, so the item is there the first time ⋯ opens.
    Waiting for the full detail (owner id, space list) hid it on a cold open for as long as
    that fetch took. Anything still unknown counts as allowed: the server is the gate
    (LOCK_AUTHOR_ONLY, LOCKED_NOTE_IN_SHARED_SPACE) and its refusal arrives as a toast.
  */
  const knownForeignOwner =
    Boolean(toolbarNote?.userId) && Boolean(identityUserId) && toolbarNote?.userId !== identityUserId;
  const knownInSharedSpace = (toolbarNote?.spaces?.length ?? 0) > 0 || isSharedContext;
  const canLockNote =
    !isGuest &&
    !isDraftNoteRoute &&
    !readOnlyForeignNote &&
    Boolean(toolbarNoteId) &&
    !knownForeignOwner &&
    (toolbarNote?.noteType ?? 'default') === 'default' &&
    (noteLocked || !knownInSharedSpace);

  // Load ahead, not on open: fetch the PIN sheet chunk while the note is being read, so
  // Lock note never waits on the network after the click.
  useEffect(() => {
    if (!canLockNote) return;
    // Best-effort, like prefetch-note-page-chunk.ts: a miss right after a deploy is expected,
    // and the real open reports through the router while main.tsx owns recovery.
    const load = () => void import('./PrototypePinSheet').catch(() => {});
    const idle = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(load);
    else window.setTimeout(load, 1500);
  }, [canLockNote]);

  useEffect(() => {
    setHistoryOpen(false);
  }, [toolbarNoteId]);
  const sharedSpaceNames = toolbarNote?.spaces?.map((space) => space.title).filter(Boolean) ?? [];
  /*
    The space a new note would be started in — resolved from navigation directly, not from
    `contextualSpaceAccess`, which is note-scoped and null whenever no note is open. Reading
    that one made every channel look like "not a channel" on the channel's own dashboard.
  */
  const { access: composeTargetAccess } = useNavigationSharedSpaceAccess(visibleComposeTarget);
  const composeTargetIsChannel = isMinistryBroadcastSpace({
    type: composeTargetAccess?.space.type,
    orgId: composeTargetAccess?.space.orgId,
  });
  const canComposeInContext = canComposeInSpace({
    type: composeTargetAccess?.space.type ?? contextualSpaceAccess?.space.type,
    orgId: composeTargetAccess?.space.orgId ?? contextualSpaceAccess?.space.orgId,
    role: composeTargetAccess?.role ?? contextualSpaceAccess?.role,
  });
  /* The Activity half is the space switcher's trigger here, so the dot that used to live on
     the switcher's own button belongs on it. */
  const unseen = useSpaceSwitcherUnseen({ homeSpaceId, activeSpaceId });

  // Name the destination up front — "New note" never said where it would land.
  const activeSpaceTitle = contextualSpaceAccess?.space.title?.trim();
  const composeDestinationLabel =
    visibleComposeTarget && visibleComposeTarget !== homeSpaceId && activeSpaceTitle
      ? `New note in ${activeSpaceTitle}`
      : 'New note in My Home';
  const contextualCapabilities = resolveNativeToolbarContextCapabilities({
    isGuest,
    hasSharedContext: isSharedContext,
    contextualAccessKnown,
    isOwnNote: !readOnlyForeignNote,
    isSpaceOwner: isContextSpaceOwner,
  });

  /* Same count the list under it will show — see `onboarding-visible-steps`. */
  const onboardingProgress = shownOnboardingProgress(onboarding.state, isGuest);
  const { spaceTitle: activeSpaceTitleForChip, space: activeSpaceRow } = useActiveSpace();
  const activeSpaceColor = activeSpaceRow?.color ?? null;

  /*
   * The space lives on the Activity segment now, not on the centre chip.
   *
   * One tile, one home: the chip names the folder or book you are looking at, and the
   * segment names the space you are in. Both showing the space put the same colour tile
   * and the same word twice in a 46px row.
   */
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const activitySegmentRef = useRef<HTMLButtonElement | null>(null);
  /*
   * The same glyph the sidebar's switcher shows, from the same component — so My Home is a
   * house and My Church is a church, not the generic Activity mark. Only a space with no
   * identity of its own falls back to `layer-group`.
   */
  const spaceGlyph = isGuest ? (
    /*
     * A guest has no space, so this fell through to the neutral `layer-group` the switcher
     * shows while nav is still resolving — a placeholder for an answer that is coming. For a
     * guest no answer is coming, and the honest one is a house: the only space they have is
     * their own, and this segment goes to it.
     */
    <ProtoHouseIcon size={PROTO_SEG_GLYPH_SIZE} />
  ) : homeSpaceId ? (
    <SpaceSwitcherTriggerIcon
      space={activeSpaceRow}
      isMinistry={Boolean(activeSpaceRow && isMinistryBroadcastSpace(activeSpaceRow))}
      inSharedSpace={Boolean(activeSpaceTitleForChip)}
      inMyChurchMode={Boolean(activeChurchOrgId)}
      hasHome={Boolean(homeSpaceId)}
      glyphSize={PROTO_SEG_GLYPH_SIZE}
      tileSize={PROTO_SEG_ICON_SIZE}
    />
  ) : undefined;

  const onCompose = () => {
    /*
     * A guest composes too, into no space at all — the note is saved to this device by
     * `handleNoteSave`, which never asks where it belongs. So the target check below, which is
     * about which of a member's spaces receives the note, has nothing to decide for them and
     * would only stop a session that works.
     */
    if (!isGuest && (!visibleComposeTarget || !canComposeInContext)) return;
    if (isMobileSidebar) closeDrawer({ preserveHistory: true });
    /* `?? undefined` because a guest has no target and the session takes none — the early
       return above used to guarantee this was a string. */
    /* A ministry channel is never handed over as the target: its followers would see the
       draft on the first autosave. The note page holds it in My Home and offers the channel
       as a deliberate publish (see `heldBackChannel` there). */
    beginPrototypeComposeSession({
      targetSpaceId: composeTargetIsChannel ? undefined : (visibleComposeTarget ?? undefined),
    });
    navigate({ to: prototypeHomeRouteTo(), state: SHELL_SWITCH_STATE });
  };

  /*
   * The reader had no permanent door. Every way in was conditional on state a new account does
   * not have yet — a verse of the day that can be dismissed, a reading position that only
   * exists once you have read, a scripture index built from notes you have not written — so
   * someone with an empty account could not reach it at all except by typing the URL.
   */
  const { mode, isOnReadPage, hasNoteToResume, openActivity, openNote, openReader } =
    useShellModeNav();
  const harvous4 = isHarvous4Preview();

  const onSidebarButton = () => {
    if (isMobileSidebar) toggleDrawer();
    else toggleDesktopSidebar();
  };

  /*
   * Reaching for the "show sidebar" orb is the reader stating a preference, so it goes
   * through the toggle rather than through `ensureSidebarExpanded` — that one exists for the
   * app opening the rail on someone's behalf (a chip, a drilldown), which must not be
   * mistaken for them asking. On mobile there is no preference to record; the drawer is
   * transient by nature.
   */
  const onShowSidebar = () => {
    if (isMobileSidebar) ensureSidebarExpanded();
    else toggleDesktopSidebar();
  };

  const showShiftHints = usePrototypeShiftHints();

  /**
   * The reader is a document too, so it gets the same details orb in the same slot —
   * a second, differently-placed control for "show me this document's panel" would be
   * two vocabularies for one idea. Its availability is simpler than a note's: a chapter
   * is always loadable, so there is nothing to wait on. `isOnReadPage` comes from the
   * same hook that drives the Notes/Bible switch, so the two cannot disagree.
   */
  const showNoteDetailsOrb =
    prototypeToolbarNoteDetailsAvailable({
      isOnNotePage,
      toolbarNoteId,
      toolbarNoteLoading,
      hasToolbarNote: !!toolbarNote,
      isDraftNoteRoute,
    }) || isOnReadPage;

  useEffect(() => {
    if (!showNoteDetailsOrb && (inspectorOpen || inspectorExiting)) {
      closeInspector();
    }
  }, [showNoteDetailsOrb, inspectorOpen, inspectorExiting, closeInspector]);

  const openFindPopover = useCallback(() => {
    const anchor = isMobileSidebar ? overflowMenuButtonRef.current : findButtonRef.current;
    findPopover.openFrom(anchor);
  }, [isMobileSidebar, findPopover.openFrom]);

  const openSharePopover = useCallback(() => {
    if (noteLocked) {
      toast.info('Remove the lock first to share it.');
      return;
    }
    const anchor = isMobileSidebar ? overflowMenuButtonRef.current : shareButtonRef.current;
    sharePopover.openFrom(anchor);
  }, [isMobileSidebar, noteLocked, sharePopover.openFrom]);

  useEffect(() => {
    if (!contextualCapabilities.canShare && sharePopover.isOpen) {
      sharePopover.dismiss();
    }
  }, [contextualCapabilities.canShare, sharePopover.dismiss, sharePopover.isOpen]);

  useEffect(() => {
    if (!isOnNotePage || !toolbarNoteId) return;
    const onOpenFind = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.noteId && String(d.noteId) !== String(toolbarNoteId)) return;
      openFindPopover();
    };
    window.addEventListener('prototypeOpenFindInNote', onOpenFind as EventListener);
    return () => window.removeEventListener('prototypeOpenFindInNote', onOpenFind as EventListener);
  }, [isOnNotePage, toolbarNoteId, openFindPopover]);

  /*
   * There is only one rail left — admin's — so everywhere else the sidebar controls open
   * nothing.
   *
   * Left ungated on a phone, the drawer toggle stayed in the toolbar after the rail was
   * deleted: tapping it set `proto-shell--drawer-open` and mounted the overlay over a drawer
   * with no contents, which is a control that does nothing and a scrim that eats the next tap.
   * The collapsed-rail controls beside it had the same problem on desktop — an expand button
   * for a rail that cannot expand.
   */
  const hasRail = !hideSidebar && isPrototypeAdminPath(pathname);

  const showCollapsedSidebarControls =
    hasRail && !isUnified && (desktopSidebarCollapsed || sidebarExiting);

  return (
    <div className="proto-toolbar-inner">
      <div className="proto-toolbar-left">
        {/* Back to the note or chapter you came from — the installed app has no browser back. */}
        {backTarget ? (
          <button
            type="button"
            className="proto-toolbar-icon-btn"
            onClick={() => window.history.back()}
            title="Back"
            aria-label="Back to the previous page"
          >
            <Icon name="caret-left" size={PROTO_TOOLBAR_ORB_ICON_SIZE} />
          </button>
        ) : null}
        {isUnified && hasRail ? (
          <PrototypeToolbarShortcutItem shortcut="S" showShortcut={showShiftHints}>
            <button
              type="button"
              className="proto-toolbar-icon-btn"
              onClick={onSidebarButton}
              title="Sidebar"
              aria-label="Toggle sidebar drawer"
            >
              <SplitColumnToggleIcon
                side="left"
                open={drawerOpen && !sidebarExiting}
                size={PROTO_TOOLBAR_ORB_ICON_SIZE}
              />
            </button>
          </PrototypeToolbarShortcutItem>
        ) : null}
        {showCollapsedSidebarControls ? (
          <PrototypeToolbarShortcutItem shortcut="S" showShortcut={showShiftHints}>
            <button
              type="button"
              className="proto-toolbar-icon-btn"
              title="Show sidebar"
              aria-label="Show sidebar"
              onClick={onShowSidebar}
            >
              <SplitColumnToggleIcon side="left" open={false} size={PROTO_TOOLBAR_ORB_ICON_SIZE} />
            </button>
          </PrototypeToolbarShortcutItem>
        ) : null}
        {/* The three things you can be doing here, as one control. */}
        <ShellModeSegmented
          harvous4={harvous4}
          mode={mode}
          unseenLabel={unseen.label}
          hasNoteToResume={hasNoteToResume}
          onOpenActivity={openActivity}
          onOpenNote={() => openNote(onCompose)}
          onOpenReader={openReader}
          /*
           * A guest can compose in the sense this flag governs: the half is live, and pressing
           * it explains what writing needs (see `onCompose`). Left false, the label became
           * "Composing is not available in this channel yet" — true of a channel someone lacks
           * permission in, and quite wrong about a visitor who simply has no account yet.
           */
          canCompose={canComposeInContext || isGuest}
          /*
           * `disabled` here means "no home space yet", which for a member is a moment during
           * boot and for a guest is permanent — so this disabled the entire Activity / Note /
           * Bible control for the whole visit. Reading and moving around the app do not need a
           * space; only writing into one does, and that is decided a line above.
           */
          disabled={!homeSpaceId && !isGuest}
          showShortcuts={showShiftHints}
          composeLabel={composeDestinationLabel}
          spaceGlyph={spaceGlyph}
          spaceLabel={activeSpaceTitleForChip ?? (activeChurchOrgId ? 'My Church' : 'My Home')}
          spaceMenuOpen={spaceMenuOpen}
          /* No menu exists for them, so the segment must not advertise one. */
          hasSpaceMenu={!isGuest}
          onOpenSpaceMenu={() => {
            /*
             * `SpaceSwitcherMenu` renders nothing without a home space, which for a guest is
             * permanent — so the second press on the Activity segment opened no menu, while
             * the button went on claiming `aria-expanded` over one. Spaces are an account's.
             */
            if (isGuest) {
              offerGuestAccount('Spaces');
              return;
            }
            setSpaceMenuOpen((open) => !open);
          }}
          spaceMenuTriggerRef={activitySegmentRef}
        />
        {/* Renders no trigger of its own — the Activity segment above is the button, and
            the seg-track it sits in expects exactly three children. */}
        <SpaceSwitcherMenu
          homeSpaceId={homeSpaceId}
          authReady={!!homeSpaceId}
          trigger="external"
          open={spaceMenuOpen}
          onOpenChange={setSpaceMenuOpen}
          anchorRef={activitySegmentRef}
        />
      </div>

      <div className="proto-toolbar-center">
        {/* ⇧K, the same chord the panel already answers — the chip is the only toolbar
            control that was silent under a Shift hold, and it is the one most worth
            reaching by key. */}
        <PrototypeToolbarShortcutItem shortcut="K" showShortcut={showShiftHints}>
          <PrototypeLibraryChip
            mode={mode}
            /* Hidden while the panel is *up*, not while it is leaving. The chip has to be
               back on screen during the exit or there is nothing for the shrinking panel to
               dissolve into — it was the second half of the crossfade that never played. */
            panelOpen={Boolean(libraryPanelView) && !libraryPanelExiting}
            onOpen={(rect) => {
              /*
               * The panel is search and the lists it searches, and both are the account's — a
               * guest has no space for either to read from, so it opened onto nothing. Answered
               * here rather than inside the panel because there is no version of that surface
               * worth showing them: an empty search over an empty library is not a preview of
               * the feature, it is a blank box.
               *
               * Before the rect work below, so a press that only explains itself does not also
               * publish a morph origin for a panel that will not open.
               */
              if (isGuest) {
                offerGuestAccount('Search');
                return;
              }
              /* Clearing on a failed measure matters as much as publishing on a good one:
                 a stale rect from an earlier click would morph this open out of a box the
                 chip no longer occupies. */
              if (rect) publishLibraryChipRect(rect);
              else clearLibraryChipRect();
              openLibraryPanel(LIBRARY_CHIP_OPENING_VIEW);
            }}
          />
        </PrototypeToolbarShortcutItem>
      </div>

      <div className="proto-toolbar-right">
        {isOnNotePage && toolbarNoteId ? (
          <div className="proto-toolbar-orb-group" aria-label="Note actions">
            {!isMobileSidebar ? (
              <PrototypeToolbarShortcutItem shortcut="F" showShortcut={showShiftHints}>
                <button
                  ref={findButtonRef}
                  type="button"
                  className="proto-toolbar-icon-btn"
                  title="Find in note (Shift+F)"
                  aria-label="Find in note"
                  aria-haspopup="dialog"
                  aria-expanded={findPopover.isOpen && !findPopover.exiting}
                  onClick={() => findPopover.toggleFrom(findButtonRef.current)}
                >
                  <Icon name="magnifying-glass" size={PROTO_TOOLBAR_ORB_ICON_SIZE} />
                </button>
              </PrototypeToolbarShortcutItem>
            ) : null}
            {findPopover.isOpen ? (
              <PrototypeFindInNotePopover
                noteId={toolbarNoteId}
                anchorRect={findPopover.anchorRect}
                exiting={findPopover.exiting}
                onDismiss={findPopover.dismiss}
              />
            ) : null}

            {/*
              * Reserve the orb rather than letting it pop in.
              *
              * `useNote` paints instantly from a sessionStorage snapshot, so a note opened
              * in this session looks fine — but a hard refresh onto a note URL, or a tap on
              * a Bible-reader margin bar, has no snapshot, and Share and ⋯ were simply
              * absent for the whole fetch and then appeared, shoving the row. Holding their
              * width keeps the toolbar still while the answer arrives.
              */}
            {isOnNotePage && toolbarNoteId && !isMobileSidebar && toolbarNoteLoading ? (
              <span className="proto-toolbar-icon-btn proto-toolbar-icon-btn--placeholder" aria-hidden />
            ) : null}
            {toolbarNote && toolbarNoteId && !isMobileSidebar && !readOnlyForeignNote && contextualCapabilities.canShare ? (
              <>
                <button
                  ref={shareButtonRef}
                  type="button"
                  className="proto-toolbar-icon-btn"
                  title={
                    noteLocked
                      ? 'Locked notes can’t be shared'
                      : toolbarNote.isPublic
                        ? 'This note has a share link'
                        : 'Share note'
                  }
                  aria-label={toolbarNote.isPublic ? 'Manage share link' : 'Share note'}
                  aria-haspopup="dialog"
                  aria-expanded={sharePopover.isOpen && !sharePopover.exiting}
                  onClick={() =>
                    noteLocked
                      ? toast.info('Remove the lock first to share it.')
                      : sharePopover.toggleFrom(shareButtonRef.current)
                  }
                >
                  <Icon name="share" size={PROTO_TOOLBAR_ORB_ICON_SIZE} />
                  {toolbarNote.isPublic ? (
                    <span className="proto-toolbar-icon-btn__share-dot" aria-hidden />
                  ) : null}
                </button>
              </>
            ) : null}
            {sharePopover.isOpen && toolbarNote && toolbarNoteId && contextualCapabilities.canShare ? (
              <PrototypeSharePopover
                noteId={toolbarNoteId}
                noteTitle={toolbarNote.title ?? null}
                isPublic={!!toolbarNote.isPublic}
                shareToken={toolbarNote.shareToken ?? null}
                sharedSpaceNames={sharedSpaceNames}
                anchorRect={sharePopover.anchorRect}
                exiting={sharePopover.exiting}
                onDismiss={sharePopover.dismiss}
              />
            ) : null}

            {/* The menu genuinely cannot render without a space id — every action it offers is
                addressed by one — so hold its place until navigation has produced one. */}
            {!noteSpaceId ? (
              <span className="proto-toolbar-icon-btn proto-toolbar-icon-btn--placeholder" aria-hidden />
            ) : null}
            {noteSpaceId ? (
              <PrototypeNoteMoreMenu
                noteId={toolbarNoteId}
                spaceId={noteSpaceId}
                homeSpaceId={homeSpaceId ?? undefined}
                currentSharedSpaceId={currentSharedSpaceId ?? undefined}
                currentSharedSpaceTitle={
                  toolbarNote?.spaces?.find((space) => space.id === currentSharedSpaceId)?.title ??
                  contextualSpaceAccess?.space.title
                }
                canRemoveFromCurrentSpace={contextualCapabilities.canRemove}
                canPin={contextualCapabilities.canPin}
                overflowActions={isMobileSidebar}
                isPublic={!!toolbarNote?.isPublic}
                readOnlyForeign={readOnlyForeignNote}
                lockState={canLockNote ? (noteLocked ? 'locked' : 'unlocked') : undefined}
                menuButtonRef={overflowMenuButtonRef}
                onHistory={
                  canShowHistory && toolbarNoteId
                    ? () => {
                        setHistoryNoteId(toolbarNoteId);
                        setHistoryOpen(true);
                      }
                    : undefined
                }
                onFind={isMobileSidebar && !readOnlyForeignNote ? openFindPopover : undefined}
                onShare={
                  isMobileSidebar && toolbarNote && !readOnlyForeignNote && contextualCapabilities.canShare
                    ? openSharePopover
                    : undefined
                }
              />
            ) : null}
            {historyNoteId ? (
              <Suspense fallback={null}>
                <PrototypeNoteHistorySheet
                  open={historyOpen}
                  noteId={historyNoteId}
                  onOpenChange={setHistoryOpen}
                />
              </Suspense>
            ) : null}
          </div>
        ) : null}

        <div className="proto-toolbar-orb-group proto-toolbar-orb-group--trailing" aria-label="Toolbar">
          {showNoteDetailsOrb ? (
            <PrototypeToolbarShortcutItem shortcut="D" showShortcut={showShiftHints}>
              <button
                type="button"
                className="proto-toolbar-icon-btn"
                data-active={inspectorOpen ? 'true' : 'false'}
                title={
                  isOnReadPage
                    ? inspectorOpen
                      ? 'Hide reading details'
                      : 'Show reading details'
                    : inspectorOpen
                      ? 'Hide note details'
                      : 'Show note details'
                }
                aria-label={
                  isOnReadPage
                    ? inspectorOpen
                      ? 'Hide reading details'
                      : 'Show reading details'
                    : inspectorOpen
                      ? 'Hide note details'
                      : 'Show note details'
                }
                onClick={toggleInspector}
              >
                <SplitColumnToggleIcon
                  side="right"
                  open={inspectorOpen && !inspectorExiting}
                  size={PROTO_TOOLBAR_ORB_ICON_SIZE}
                />
              </button>
            </PrototypeToolbarShortcutItem>
          ) : null}

          {/*
            The checklist, from wherever you are.

            It only ever rendered at the top of Activity, so the surface that explains the app
            was the one you had to already know how to reach. Shown only while there is a
            checklist to show — `visible` is false once it is finished or put away — so this is
            not a permanent piece of chrome, it is the chrome of a phase.
          */}
          {onboarding.visible ? (
            <button
              ref={onboardingButtonRef}
              type="button"
              className="proto-toolbar-icon-btn proto-onboarding-chip"
              title="Getting started"
              aria-label={`Getting started, ${onboardingProgress.done} of ${onboardingProgress.total} done`}
              aria-haspopup="dialog"
              aria-expanded={onboardingPopover.isOpen && !onboardingPopover.exiting}
              onClick={() => onboardingPopover.toggleFrom(onboardingButtonRef.current)}
            >
              <Icon name="list-check" size={12} aria-hidden />
              {/*
                The word, where there is room for it. "2/4" alone is a fraction of nothing in
                particular — it counts something, and the toolbar gives no clue what. The label
                is what makes the control legible on sight rather than on hover, and it drops
                out below the shell's mobile breakpoint where the count and the glyph carry it.
              */}
              <span className="proto-onboarding-chip__label">Getting started</span>
              <span className="proto-onboarding-chip__count" aria-hidden>
                {onboardingProgress.done}/{onboardingProgress.total}
              </span>
            </button>
          ) : null}
          {onboardingPopover.isOpen ? (
            <PrototypeOnboardingPopover
              anchorRect={onboardingPopover.anchorRect}
              exiting={onboardingPopover.exiting}
              onDismiss={onboardingPopover.dismiss}
            />
          ) : null}

          {/* Offline, saving, or failed — nothing at all while caught up. A guest has nothing
              to sync. */}
          {isGuest ? null : <PrototypeSyncStatusButton />}

          {/* Harvous 4 preview: writing is an action, not a place. Always a fresh page —
              the note you left is under Pick up on Today and in Search's recents. */}
          {harvous4 ? (
            <button
              type="button"
              className="proto-toolbar-write proto-ink-on-accent"
              onClick={() => {
                playSound('nav.select');
                onCompose();
              }}
              disabled={(!homeSpaceId && !isGuest) || !(canComposeInContext || isGuest)}
              title={canComposeInContext || isGuest ? composeDestinationLabel : 'Writing is not available here yet'}
              aria-label={canComposeInContext || isGuest ? composeDestinationLabel : 'Writing is not available here yet'}
            >
              <Icon name="pen-to-square" size={14} />
              <span>Write</span>
            </button>
          ) : null}

          <AccountMenu iconSize={PROTO_TOOLBAR_ORB_ICON_SIZE} />
        </div>
      </div>
    </div>
  );
}
