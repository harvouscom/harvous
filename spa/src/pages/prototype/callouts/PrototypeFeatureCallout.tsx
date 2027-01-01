/**
 * The feature callout card — one at a time (or a pair shipped together), picked by `pickCallout`, put away for good on the
 * account when it is dismissed or acted on.
 *
 * Two placements of the same card:
 * - `corner` — desktop. Floating in the window's bottom-right, above an open dock, mounted once
 *   in the shell. It steps aside for the Harvous 3 welcome, the inspector and the keyboard.
 * - `dock` — phones. Folded to one line in Home's dock band, just above the note starter, and
 *   grown in place into the full card when tapped. It used to sit at the top of Today, in the
 *   flow of the page — a whole card between the greeting and what you came to pick up.
 *
 * Exactly one of the two renders for a given layout, so the card is never on screen twice.
 * (`inline` remains as a card style for the design gallery.)
 *
 * Anatomy, from Claude's own callouts: a drawing of the thing, a title, one line, one button,
 * and a round × riding the top-right corner. The button is the one blue on the card — the
 * accent gradient with white text, as everywhere. Non-modal: it does not take focus, trap it, or
 * dim anything; Tab reaches it and Escape puts it away.
 */
import { useUser } from '@clerk/clerk-react';
import { OWN_SIGN_IN } from '@/lib/own-sign-in';
import { RELEASE_NOTES_INDEX_URL } from '@/utils/release-notes-url';
import { WELCOME_4_SEEN_KEY, hadHarvousBefore } from '../welcome4-gate';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import '../../../styles/prototype-callouts.css';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { appVersion } from '@/utils/app-version';
import { markCalloutSeen } from '@/utils/onboarding-state';
import { prototypeHomeRouteTo, prototypeHref } from '@/lib/prototype-path';
import { updateOnboardingState } from '../../../lib/proto-onboarding-sync';
import { useHarvousIdentity } from '../../../hooks/useHarvousIdentity';
import { useHasFeature } from '../../../hooks/useHasFeature';
import { useProtoShell } from '../../../layouts/proto-shell-context';
import { useProtoOverlayMotion } from '../../../hooks/useProtoOverlayMotion';
import { isAppUpdateToastHeld, subscribeAppUpdateToastHold } from '../welcome3-bridge';
import { useOnboardingState } from '../useOnboardingState';
import CalloutIllustration, { type CalloutIllustrationKey } from './CalloutIllustration';
import PrototypeFounderLetterSheet from '../PrototypeFounderLetterSheet';
import { useNoticeItems } from './use-notice-items';
import type { CalloutStackItem } from './callout-stack-item';
import { useAcknowledgeLegal, useLegalStatus } from '../../../hooks/queries/useLegalStatus';
import { LEGAL_CHANGES_URL, legalDocumentsPhrase, type LegalDocument } from '@/utils/legal-versions';
import {
  CALLOUTS,
  CALLOUT_RETIRED_AT,
  lastSeenAt,
  needsDiscoverCatalog,
  pickCalloutWithSuperseded,
  withListedDiscoverCallouts,
  type Callout,
  type CalloutActionContext,
} from './callout-registry';
import { SIGN_IN_MOVES_ON, signInMoveCallout } from './sign-in-move-callout';
import { admitStackItems, readShownIds, rememberShownIds } from './callout-stack-admission';
import { useAccountCreatedAt } from './use-account-created-at';
import { useDiscoverListings } from '../../../hooks/queries/useDiscoverListings';
import { markPendingDiscoverKind } from '../../../lib/pending-discover-kind';

/** The id the legal notice wears — not in the registry; it is due by the server's version check. */
export const LEGAL_NOTICE_ID = 'legal-notice';

/**
 * "We've updated our Privacy Policy" — due whenever a document has changed since this account
 * last acknowledged it, which a seen flag cannot express: the same notice must come back for
 * the next version. Outranks every feature callout.
 */
export function legalNoticeCallout(due: readonly LegalDocument[]): Callout | null {
  if (due.length === 0) return null;
  return {
    id: LEGAL_NOTICE_ID,
    title: `We’ve updated our ${legalDocumentsPhrase(due)}`,
    body:
      due.length === 2
        ? 'Clearer about what we keep, why, and what deleting your account removes.'
        : due[0] === 'privacy'
          ? 'Clearer about what we keep, why, and what deleting your account removes.'
          : 'Now covering Plus, shared spaces, Discover and connected AI apps.',
    illustration: 'legal',
    action: { label: 'Review changes', href: LEGAL_CHANGES_URL },
    audience: 'members',
    priority: 100,
  };
}

/** Settled when the app is built, so an app without our own sign-in asks nothing here. */
const useHadHarvousBefore = OWN_SIGN_IN ? () => hadHarvousBefore(useUser().user) : () => false;

/** The address a member will sign in with after the move. Asks nothing in a build with no date. */
const useMainEmail = SIGN_IN_MOVES_ON && !OWN_SIGN_IN ? () => useUser().user?.primaryEmailAddress?.emailAddress : () => undefined;

/**
 * What the Harvous 4 opening leaves behind: due for exactly the people who were shown it, which a
 * ship date can't say, and there as soon as it closes.
 */
export function harvous4Callout(seen: Record<string, string> | undefined): Callout | null {
  if (!seen?.[WELCOME_4_SEEN_KEY] || seen['harvous-4']) return null;
  return {
    id: 'harvous-4',
    title: 'What’s new in Harvous',
    body: 'Notebooks, a shelf, and more to do together.',
    illustration: 'harvous-4',
    action: { label: 'Take a look', href: RELEASE_NOTES_INDEX_URL },
    audience: 'members',
    priority: 50,
  };
}

/** Scroll Home's Today tabs into view, once the route has rendered them. */
function scrollToTodayTabs(): void {
  let tries = 0;
  const attempt = () => {
    const el = document.querySelector('.proto-feed-tabs');
    if (el) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    if (tries++ < 20) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/**
 * The callout to show, if any, and the two ways to answer it.
 *
 * Renders nothing until the account's onboarding record has answered (`hydrated`), so a card put
 * away on another device does not flash here before the record arrives.
 *
 * `hydrated`, not `ready`. `ready` is also true from this device's cached copy, which is right for
 * the checklist (paint what you last knew) and wrong for a card: the cache predates whatever was
 * put away since on the phone, so the card showed for a second and then vanished when the account
 * answered — and, having been on screen, it was remembered as shown and kept its place in the
 * stack. Plus is waited for for the same reason: until the subscription answers everyone reads as
 * free, so a Plus member was shown the "get Plus" card before the one meant for them.
 */
export function useActiveCallouts(): {
  /** The one to show, then its companion if it has one — at most two. */
  callouts: Callout[];
  dismiss: (callout: Callout) => void;
  act: (callout: Callout, which?: 'action' | 'secondary') => void;
} {
  const { state, hydrated } = useOnboardingState();
  const { isGuest } = useHarvousIdentity();
  const plus = useHasFeature('review');
  /* A guest has no subscription to wait for — its query never runs, so `ready` never comes. */
  const plusSettled = isGuest || plus.ready;
  const account = useAccountCreatedAt();
  const navigate = useNavigate();
  const { openExpandedSidebar } = useProtoShell();

  /* The catalog loads only while a Discover callout could be due, never on every Home. */
  const wantsCatalog = !isGuest && hydrated && needsDiscoverCatalog(CALLOUTS, state.calloutsSeen, Date.now());
  const catalog = useDiscoverListings({ enabled: wantsCatalog });
  const registry = withListedDiscoverCallouts(CALLOUTS, catalog.data?.listings);

  const legal = useLegalStatus();
  const acknowledge = useAcknowledgeLegal();
  const legalDue = legal.data?.due ?? [];
  const legalNotice = isGuest ? null : legalNoticeCallout(legalDue);

  const harvous4 = OWN_SIGN_IN && !isGuest ? harvous4Callout(state.calloutsSeen) : null;

  /* Waits for both answers — the account's seen record and its legal standing — so neither a
     put-away card nor a feature card the notice should outrank flashes up first. */
  const signInMove = signInMoveCallout(SIGN_IN_MOVES_ON, useMainEmail(), state.calloutsSeen);

  const { callout, companion, superseded } =
    hydrated && plusSettled && account.ready && (isGuest || legal.isFetched)
      ? pickCalloutWithSuperseded(
          registry,
          state.calloutsSeen,
          {
            isGuest,
            isPlus: plus.has,
            appVersion: appVersion(),
            now: Date.now(),
            accountCreatedAt: account.createdAt,
          },
          [signInMove, legalNotice, harvous4].filter((entry): entry is Callout => entry !== null),
          readShownIds(),
        )
      : { callout: null, companion: null, superseded: [] };

  /* Older callouts the shown one makes redundant are retired unseen, so they do not trickle out
     one a day after it. Recorded at the epoch, which never starts the quiet period. */
  const supersededIds = superseded.map((entry) => entry.id).join(',');
  useEffect(() => {
    if (!supersededIds) return;
    updateOnboardingState((current) =>
      supersededIds.split(',').reduce((next, id) => markCalloutSeen(next, id, CALLOUT_RETIRED_AT), current),
    );
  }, [supersededIds]);

  /* Answering the legal notice, either way, is acknowledging it: the reader was shown it. */
  const markSeen = useCallback(
    (id: string) => {
      if (id === LEGAL_NOTICE_ID) {
        acknowledge.mutate({ documents: legalDue, surface: 'notice' });
        return;
      }
      updateOnboardingState((current) => markCalloutSeen(current, id, new Date().toISOString()));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [acknowledge.mutate, legalDue.join(',')],
  );

  const dismiss = useCallback((callout: Callout) => markSeen(callout.id), [markSeen]);

  const act = useCallback(
    (callout: Callout, which: 'action' | 'secondary' = 'action') => {
      markSeen(callout.id);
      const ctx: CalloutActionContext = {
        openHomeTabs: () => {
          void navigate({ to: prototypeHomeRouteTo() });
          scrollToTodayTabs();
        },
        openSettings: (path) => void navigate({ to: prototypeHref(path) as never }),
        openBibleMap: () => openExpandedSidebar('bible-map'),
        openUpgrade: () => void navigate({ to: '/upgrade' }),
        /* On the Threads chip, where a study plan is listed, so the card's plan is in view. */
        openDiscover: () => {
          markPendingDiscoverKind('pack');
          openExpandedSidebar('discover');
        },
      };
      if (which === 'secondary') {
        callout.secondary?.run(ctx);
      } else if ('href' in callout.action) {
        window.open(callout.action.href, '_blank', 'noopener,noreferrer');
      } else {
        callout.action.run(ctx);
      }
    },
    [markSeen, navigate, openExpandedSidebar],
  );

  const callouts = [callout, companion].filter((entry): entry is Callout => entry !== null);
  return { callouts, dismiss, act };
}

/**
 * Everything the stack holds right now, in order: the legal notice or the feature callouts (two
 * at most, when two shipped close together), then Harvous's own notices. The founder's letter
 * opens from here, so the host renders its sheet.
 */
function useCalloutStack() {
  const { callouts, dismiss, act } = useActiveCallouts();
  const notices = useNoticeItems();
  const items: CalloutStackItem[] = callouts.map((callout) => ({
    id: callout.id,
    title: callout.title,
    body: callout.body,
    illustration: callout.illustration,
    actionLabel: callout.action.label,
    act: () => act(callout),
    secondary: callout.secondary && { label: callout.secondary.label, act: () => act(callout, 'secondary') },
    dismiss: () => dismiss(callout),
  }));
  /* Harvous 4's own card says what the release's would have. */
  const announces4 = callouts.some((callout) => callout.id === 'harvous-4');
  items.push(...notices.items.filter((item) => !(announces4 && item.illustration === 'whats-new')));
  /* Two cards at most, and no refilling within a day of putting one away. */
  const { state } = useOnboardingState();
  /* Nothing behind the Harvous 4 opening, or its cards would count as already on screen and keep
     the place of the one that follows it. */
  const openingDue = useHadHarvousBefore() && !state.calloutsSeen?.[WELCOME_4_SEEN_KEY];
  const admitted = admitStackItems(openingDue ? [] : items, {
    shownIds: readShownIds(),
    lastDismissedAt: lastSeenAt(state.calloutsSeen),
    now: Date.now(),
  });
  return {
    items: admitted,
    founderLetterOpen: notices.founderLetterOpen,
    closeFounderLetter: notices.closeFounderLetter,
  };
}

/** Once cards are actually on screen, they keep their place through the quiet period. */
function useRememberShown(items: readonly CalloutStackItem[], showing: boolean): void {
  const ids = items.map((item) => item.id).join(',');
  useEffect(() => {
    if (showing && ids) rememberShownIds(ids.split(','));
  }, [showing, ids]);
}

type CardContent = {
  title: string;
  body: string;
  illustration?: CalloutIllustrationKey;
  action: { label: string };
  secondary?: { label: string; act?: () => void };
};

/** The card alone, for the design gallery and anything else that supplies its own answers. */
export function CalloutCard({
  callout,
  variant,
  compact = false,
  actionStyle = 'button',
  exiting = false,
  onDismiss,
  onAct,
  onFold,
}: {
  callout: CardContent;
  variant: 'corner' | 'inline' | 'dock';
  /** Without the drawing, for a card that has none. */
  compact?: boolean;
  /**
   * `button` — the full-width blue button, for a card on its own. `arrow` — the action's words
   * beside a quiet arrow circle, for cards listed together: four blue buttons down an opened
   * stack were four loudest things on the screen, all saying the same "do this".
   */
  actionStyle?: 'button' | 'arrow';
  exiting?: boolean;
  onDismiss: () => void;
  onAct: () => void;
  /**
   * Fold the card back to its one-line chip, without answering it. Only the phone's dock card
   * has one; it rides the top-left corner, opposite the ×, which puts the card away for good.
   */
  onFold?: () => void;
}) {
  const titleId = useId();
  const art = !compact && callout.illustration;
  return (
    <div
      className={[
        'proto-callout',
        `proto-callout--${variant}`,
        art ? null : 'proto-callout--compact',
        exiting ? 'proto-callout--exiting' : null,
      ]
        .filter(Boolean)
        .join(' ')}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          // Folding is the gentler answer where there is one: Escape means "away", not "never".
          (onFold ?? onDismiss)();
        }
      }}
    >
      {onFold ? (
        <button type="button" className="proto-callout__fold" aria-label="Show less" onClick={onFold}>
          <Icon name="chevron-down" size={12} aria-hidden />
        </button>
      ) : null}
      <button type="button" className="proto-callout__close" aria-label="Dismiss" onClick={onDismiss}>
        <Icon name="xmark" size={13} aria-hidden />
      </button>
      {art ? (
        <div className="proto-callout__art">
          <CalloutIllustration name={callout.illustration!} />
        </div>
      ) : null}
      <p id={titleId} className="proto-callout__title">
        {callout.title}
      </p>
      <p className="proto-callout__body">{callout.body}</p>
      {actionStyle === 'arrow' ? (
        <button type="button" className="proto-callout__go" onClick={onAct}>
          <span>{callout.action.label}</span>
          <span className="proto-callout__go-circle" aria-hidden>
            <Icon name="arrow-right" size={12} />
          </span>
        </button>
      ) : (
        <button type="button" className="proto-settings-btn proto-callout__action" onClick={onAct}>
          {callout.action.label}
        </button>
      )}
      {callout.secondary ? (
        <button type="button" className="proto-callout__secondary" onClick={callout.secondary.act}>
          {callout.secondary.label}
        </button>
      ) : null}
    </div>
  );
}

function asContent(item: CalloutStackItem): CardContent {
  return { title: item.title, body: item.body, illustration: item.illustration, action: { label: item.actionLabel }, secondary: item.secondary };
}

/**
 * The cards as a stack: the first in front, the rest as edges behind it — above it in the
 * window's corner (`up`), below it at the top of Home on a phone (`down`). Opened, every card is
 * listed, each with its own ×, and "Dismiss all" puts the lot away. The shell hands it at most
 * two (`admitStackItems`); anything else due waits, unseen, behind them.
 */
export function CalloutStack({
  items,
  variant,
  exiting = false,
  onFold,
}: {
  items: readonly CalloutStackItem[];
  variant: 'corner' | 'inline' | 'dock';
  exiting?: boolean;
  /** Passed to the front card. See `CalloutCard`. */
  onFold?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const direction = variant === 'inline' ? 'down' : 'up';
  /* Nothing left to open once there is one card. */
  useEffect(() => {
    if (items.length < 2) setOpen(false);
  }, [items.length]);
  if (items.length === 0) return null;
  const [front, ...rest] = items;

  if (open) {
    return (
      <div className={`proto-callout-stack proto-callout-stack--open`} data-direction={direction}>
        <div className="proto-callout-stack__bar">
          <button
            type="button"
            className="proto-callout-stack__text-btn"
            onClick={() => {
              for (const item of items) item.dismiss();
            }}
          >
            Dismiss all
          </button>
          <button type="button" className="proto-callout-stack__text-btn" onClick={() => setOpen(false)}>
            Show less
          </button>
        </div>
        <div className="proto-callout-stack__list">
          {items.map((item) => (
            <CalloutCard
              key={item.id}
              callout={asContent(item)}
              variant={variant}
              actionStyle="arrow"
              onDismiss={item.dismiss}
              onAct={item.act}
            />
          ))}
        </div>
      </div>
    );
  }

  const peeks = Math.min(2, rest.length);
  return (
    <div className="proto-callout-stack" data-direction={direction} data-peek={peeks}>
      {rest.length > 0 ? (
        /* The edges behind the front card, back to front: a narrower one when there are three or
           more, then the one that says how many and opens the stack. Real elements in paint
           order, so the further edge can never draw over the nearer one. */
        <div className="proto-callout-stack__edges">
          {peeks === 2 ? <span className="proto-callout-stack__edge-back" aria-hidden /> : null}
          <button
            type="button"
            className="proto-callout-stack__more"
            aria-label={`Show all ${items.length}`}
            onClick={() => setOpen(true)}
          >
            <span className="proto-callout-stack__more-label">{rest.length} more</span>
          </button>
        </div>
      ) : null}
      <CalloutCard
        callout={asContent(front!)}
        variant={variant}
        exiting={exiting}
        onDismiss={front!.dismiss}
        onAct={front!.act}
        onFold={onFold}
      />
    </div>
  );
}

/** Desktop: the stack in the window's corner. Mounted once, in the shell. */
export function PrototypeFeatureCalloutCorner() {
  const { isMobileSidebar, inspectorOpen } = useProtoShell();
  const welcomeUp = useSyncExternalStore(subscribeAppUpdateToastHold, isAppUpdateToastHeld, () => false);
  const { items, founderLetterOpen, closeFounderLetter } = useCalloutStack();
  /*
   * The cards that are leaving, kept until their exit finishes — the list empties the moment the
   * last is put away, and the stack would otherwise vanish rather than leave.
   */
  const [shown, setShown] = useState<readonly CalloutStackItem[]>([]);
  const open = items.length > 0 && !isMobileSidebar && !inspectorOpen && !welcomeUp;
  useEffect(() => {
    if (open) setShown(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items.map((item) => item.id).join(',')]);
  const { mounted, exiting } = useProtoOverlayMotion(open);
  useRememberShown(items, open);

  return (
    <>
      {mounted && shown.length > 0 && typeof document !== 'undefined'
        ? /* Portaled to body, so it carries `proto-theme` itself — outside the shell it would
             lose the tokens and conventions scoped there (the Harvous 3 welcome does the same). */
          createPortal(
            <div className="proto-theme proto-callout-anchor">
              <CalloutStack items={open ? items : shown} variant="corner" exiting={exiting} />
            </div>,
            document.body,
          )
        : null}
      {!isMobileSidebar ? <PrototypeFounderLetterSheet open={founderLetterOpen} onClose={closeFounderLetter} /> : null}
    </>
  );
}

/**
 * Phones: one line in Home's dock band, above the note starter, that grows into the card.
 *
 * Portalled into the band's compose slot alongside the starter, so it goes wherever the starter
 * goes: Home's today, unfiltered, and stepping aside whenever another dock takes the band.
 *
 * Folded is the resting state. The card is news, not the page — at full size at the top of Today
 * it pushed what you came back for below the fold on every visit until it was answered. Folding
 * answers nothing, so the card stays due; × and the button put it away, as everywhere.
 */
export function PrototypeFeatureCalloutDock() {
  const { isMobileSidebar } = useProtoShell();
  const { items, founderLetterOpen, closeFounderLetter } = useCalloutStack();
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const showing = isMobileSidebar && items.length > 0;
  useRememberShown(items, showing);

  /* Nothing left to show: come back folded next time something is due. */
  useEffect(() => {
    if (items.length === 0) setExpanded(false);
  }, [items.length]);

  /* A tap anywhere else folds it, the way a popover closes — it is floating over the page. */
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setExpanded(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [expanded]);

  if (!isMobileSidebar) return null;
  return (
    <>
      {items.length > 0 ? (
        <div ref={rootRef} className="proto-callout-dock" data-expanded={expanded ? 'true' : 'false'}>
          {expanded ? (
            <CalloutStack items={items} variant="dock" onFold={() => setExpanded(false)} />
          ) : (
            /*
             * Folded, it is the same chip whatever is behind it — "What's new" and how many —
             * like a notifications check, rather than the first card's headline. A headline
             * cut to one line beside the starter said less than the card and more than a
             * nudge, and made every visit read as a different message.
             */
            <div className="proto-callout-chip">
              <button
                type="button"
                className="proto-callout-chip__open"
                aria-expanded={false}
                aria-label={`What’s new, ${items.length}. Show`}
                onClick={() => setExpanded(true)}
              >
                <span className="proto-callout-chip__thumb proto-callout-chip__thumb--glyph" aria-hidden>
                  <Icon name="megaphone" size={12} />
                </span>
                <span className="proto-callout-chip__title">What’s new</span>
                <span className="proto-callout-chip__count" aria-hidden>
                  {items.length}
                </span>
                <span className="proto-callout-chip__chevron" aria-hidden>
                  <Icon name="chevron-down" size={11} />
                </span>
              </button>
              {/* × here puts away only what the chip stands for — every card it is holding. */}
              <button
                type="button"
                className="proto-callout-chip__close"
                aria-label="Dismiss what’s new"
                onClick={() => {
                  for (const item of items) item.dismiss();
                }}
              >
                <Icon name="xmark" size={12} aria-hidden />
              </button>
            </div>
          )}
        </div>
      ) : null}
      <PrototypeFounderLetterSheet open={founderLetterOpen} onClose={closeFounderLetter} />
    </>
  );
}
