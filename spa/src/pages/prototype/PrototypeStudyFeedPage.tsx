/**
 * Activity — your study as a stack of days, and the app's first screen.
 *
 * A day is a sheet of paper. The days behind it peek above as edges, the way a note parked
 * over the reader does, and flipping back is the same gesture in the same language: this is
 * a pile of pages you have written, not a list you scroll.
 *
 * Scrolling was the first shape and it was wrong for this surface. A feed says "here is
 * everything, keep going"; a day says "here is what this one was", which is the question
 * someone opening Harvous is actually asking. It also gives every day the same frame, so two
 * days can be compared by their shape before a word is read — and a day with nothing in it
 * still gets a sheet, because a rest day is part of the record and a stack that quietly
 * omitted it would rewrite the month into an unbroken streak.
 *
 * Readiness is settled here rather than through `isPrototypeHomePresentationReady`. That gate
 * exists because Home's recall shelf rotates modulo its candidate count, so a late query
 * reshuffles the deck under the reader. Nothing here rotates — days are days.
 */
import { landAgain, readerRouteForReference } from '../../utils/reader-nav';
import { reviewAnswersByDay, reviewDaySubjects } from '@/utils/review-activity-summary';
import PrototypeStudyFeedDateJump from './PrototypeStudyFeedDateJump';
import { studyFeedJumpStep } from '@/utils/study-feed-date-jump';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import Icon from '@/components/react/Icon';
import { prototypeNoteRouteTo, prototypeReadRouteTo, prototypeReadTodayRouteTo } from '@/lib/prototype-path';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { buildWeekStrip, weekStripNeedsOlder } from '@/utils/home-week-strip';
import {
  buildStudyFeedDays,
  parseStudyFeedScope,
  serializeStudyFeedScope,
  STUDY_FEED_SCOPE_ALL,
  type StudyFeedItem,
  type StudyFeedScope,
} from '@/utils/study-feed-items';
import { useStudyFeed } from '../../hooks/queries/useStudyFeed';
import { getNoteQueryOptions } from '../../hooks/queries/useNote';
import { useNavigation } from '../../hooks/queries/useNavigation';
import ProtoSelectMenu, { type ProtoSelectOption } from './ProtoSelectMenu';
import ProtoHouseIcon from './ProtoHouseIcon';
import ProtoSpaceMenuIcon from './ProtoSpaceMenuIcon';
import { spaceHasUnseenActivity } from './space-switcher-unseen';
import { noteParamSlug } from './proto-route-slugs';
import ProtoSpaceLoading from './ProtoSpaceLoading';
import PrototypeStudyFeedPart from './PrototypeStudyFeedPart';
import PrototypeListEmptyState from './PrototypeListEmptyState';
import PrototypePaneEmptyState from './PrototypePaneEmptyState';
import { useHistoryWindowStatus } from '../../hooks/queries/useHistoryWindowStatus';
import { lockedEdgeLabel } from '../../lib/history-window-copy';
import {
  STUDY_FEED_LOCKED_EDGE_ARIA_LABEL,
  STUDY_FEED_LOCKED_EDGE_LABEL,
  studyFeedEmptyDayCopy,
  studyFeedScopedEmptyCopy,
  studyFeedTrailEndEdge,
  summarizeStudyFeedDay,
} from './study-feed-presentation';
import { canonicalBookOrderMap } from '@/utils/scripture-passage-drill';
import type { LibraryTab } from './library-panel/library-panel-view';
import PrototypeHomeGreeting from './PrototypeHomeGreeting';
import { useHomeNotes } from './useHomeNotes';
import { useHomeSurfaceData } from './use-home-surface-data';
import { useTodaysPassageFocus } from './use-todays-passage-focus';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { usePrototypeSpaceScriptureIndex } from '../../hooks/queries/usePrototypeSpaceScriptureIndex';
import PrototypeStudyFeedToday from './PrototypeStudyFeedToday';
import { takeOnboardingStep } from './onboarding-step-handoff';
import PrototypeThreadProposalReview from './PrototypeThreadProposalReview';
import PrototypeFeedComposePrompt from './PrototypeFeedComposePrompt';
import { buildFeedComposePrompts } from './feed-compose-prompts';
import { HOME_FEED_LIMIT } from './PrototypeHomeChurchFeed';
import { useChurchFeed } from '../../hooks/queries/useChurchFeed';
import { useChurchServiceChoice } from '../../hooks/queries/useChurchServiceChoice';
import { threadClusterDrillSlug } from '@/utils/thread-cluster-bulk-actions';
import { markOnboardingLedToday, onboardingHasLedToday } from './onboarding-day-marker';
import type { SpaceNoteRow } from '../../hooks/queries/useSpace';
import type { PrototypeHighlightStudyThreadRow } from '../../hooks/queries/usePrototypeSpaceStudyThreadHighlights';
import { useLibraryPanelNav } from './library-panel/use-library-panel-nav';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { useOrganizeApi } from '../../lib/prototype-organize-runner-store';
import OptionalChunkBoundary from '../../components/OptionalChunkBoundary';

/* Off the critical path: a callout arrives after the page does. */
const PrototypeFeatureCalloutDock = lazy(() =>
  import('./callouts/PrototypeFeatureCallout').then((m) => ({ default: m.PrototypeFeatureCalloutDock })),
);

/**
 * Edges drawn above the current sheet — the days immediately behind it.
 *
 * Two, matching every other stack in the app. The cap keeps the shape a stack rather than a
 * row of tabs; reaching further back is what flipping is for.
 */
const MAX_EDGES = 2;

/**
 * Where each of the day's counts goes when you tap it.
 *
 * A number in a sentence that names a kind of thing should be a way to that kind of thing.
 * These were inert spans while the greeting's chips beside them were buttons, so the same
 * line held two pills that looked alike and behaved differently — the reader has no way to
 * tell which is which except by trying.
 */
const STAT_TAB: Record<string, LibraryTab> = {
  written: 'notes',
  marks: 'highlights',
  reads: 'scripture',
  returns: 'notes',
};

/** The focus chip names a book, and the scripture drill wants its canonical ordinal. */
function bookOrderFor(book: string): number {
  return canonicalBookOrderMap().get(book) ?? 0;
}

/** The Activity mark, so the widest scope wears the same glyph as its toolbar half. */
function ProtoLayersMark() {
  return <Icon name="layer-group" size={13} />;
}

/**
 * How far back the picker lets you reach while pages are still loading.
 *
 * Deliberately earlier than Harvous has existed. It is not a claim that anything is there —
 * `studyFeedJumpStep` settles on the oldest real sheet when the study does not go that far —
 * it just declines to guess a floor before the feed knows one.
 */
const JUMP_FLOOR_KEY = '2020-01-01';

/**
 * The note a feed item opens, or null when it opens the reader instead (or nothing).
 * `openMoment` routes by this, and row intent prefetches by it, so the two cannot disagree.
 */
function studyFeedItemNoteId(item: StudyFeedItem): string | null {
  if (item.kind === 'passage-read') return null;
  if (item.kind === 'highlight-scripture' && item.reference && /^(.+?)\s+(\d+)/.test(item.reference)) {
    return null;
  }
  return 'noteId' in item && item.noteId ? item.noteId : null;
}

export default function PrototypeStudyFeedPage() {
  const historyWindow = useHistoryWindowStatus();
  const navigate = useNavigate();
  const openTodaysPassage = useCallback(
    () => void navigate({ to: prototypeReadTodayRouteTo() }),
    [navigate],
  );
  const [scope, setScope] = useState<StudyFeedScope>(STUDY_FEED_SCOPE_ALL);
  const {
    items,
    reviewAnswers,
    isPending,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    lockedBefore,
    isError,
    refetch,
  } = useStudyFeed(scope);

  const libraryNav = useLibraryPanelNav();
  const queryClient = useQueryClient();
  const { openLibraryPanel, setSidebarThreadProposal, composeDockHostEl } = useProtoShell();
  const organize = useOrganizeApi();
  const greeting = useHomeNotes();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const scriptureQuery = usePrototypeSpaceScriptureIndex(homeSpaceId ?? undefined);

  /* One destination vocabulary for the whole surface: a prompt opens the thing it is about,
     the same way the row beneath it does. */
  const openNoteRow = useCallback(
    (row: SpaceNoteRow) => {
      navigate({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(row.id) },
        search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH },
      });
    },
    [navigate],
  );

  /*
   * Warm the note a row opens on hover, focus or press, the way the Library panel's rows
   * already do — so opening from Activity is not the one path that waits on the detail
   * fetch. The note page keys on `['note', id]` here because feed rows navigate with no
   * `space` search param. prefetchQuery honours the note's staleTime, so repeat hovers
   * are free.
   */
  const prefetchNoteById = useCallback(
    (noteId: string) => {
      void queryClient.prefetchQuery(getNoteQueryOptions(noteId)).catch(() => {});
    },
    [queryClient],
  );
  const prefetchMoment = useCallback(
    (item: StudyFeedItem) => {
      const noteId = studyFeedItemNoteId(item);
      if (noteId) prefetchNoteById(noteId);
    },
    [prefetchNoteById],
  );
  const prefetchNoteRow = useCallback((row: SpaceNoteRow) => prefetchNoteById(row.id), [prefetchNoteById]);

  const openHighlightRow = useCallback(
    (row: PrototypeHighlightStudyThreadRow) => {
      const noteId = row.parentNoteId ?? null;
      if (!noteId) return false;
      navigate({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(noteId) },
        search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH, highlight: row.id },
      });
      return true;
    },
    [navigate],
  );

  /*
   * Home's whole derivation, the same one the sidebar shows — greeting trend, all three
   * Continue slots, and the full recall deck rather than the four kinds this surface could
   * previously re-derive on its own.
   */
  const home = useHomeSurfaceData({
    homeSpaceId: homeSpaceId ?? '',
    notes: greeting.notes,
    notesListPhase: !greeting.ready ? 'loading' : greeting.notes.length > 0 ? 'list' : 'empty',
    hasMoreNotes: greeting.hasMoreNotes,
    noteTotal: greeting.noteTotal ?? undefined,
    scriptureBooks: scriptureQuery.data ?? [],
    scriptureSettled: !scriptureQuery.isPending,
    /* No note is open behind this surface, so nothing to suppress as redundant. */
    activeNoteId: undefined,
    onOpenNote: openNoteRow,
    onOpenHighlight: openHighlightRow,
    destinations: {
      /* The review is the shell's, so a grouping proposed here has somewhere to land — a
         dialog over the day, or a drawer on a phone (see the review below). */
      proposeThread: setSidebarThreadProposal,
      /* And the create-Thread sheet is the host's: the connect-suggestion card opens it, and
         so does any Thread suggestion with too few notes to review as a proposal. */
      createThread: organize?.openCreateThread ?? null,
      openThread: (threadId?: string) =>
        threadId ? libraryNav.openThread(threadId) : libraryNav.openList('threads'),
    },
  });

  /*
   * The proposal is shell state, so it would outlive this page: leave with one up and it came
   * back as a dialog the next time Activity opened, long after the card that raised it.
   */
  useEffect(() => () => setSidebarThreadProposal(undefined), [setSidebarThreadProposal]);
  /* Opening one of its notes answers the dialog too — the note is where you went. */
  const openProposalNote = useCallback(
    (row: SpaceNoteRow) => {
      setSidebarThreadProposal(undefined);
      openNoteRow(row);
    },
    [setSidebarThreadProposal, openNoteRow],
  );

  /* A proposal carries ids and titles; the day sheet already has the rows they name. */
  const notesById = useMemo(
    () => new Map(greeting.notes.map((n) => [n.id, n])),
    [greeting.notes],
  );
  const resolveProposalRow = useCallback(
    (brief: { id: string; title: string | null }): SpaceNoteRow =>
      notesById.get(brief.id) ?? ({ id: brief.id, title: brief.title } as SpaceNoteRow),
    [notesById],
  );
  const navigation = useNavigation();
  /*
   * Only the spaces someone actually shares with other people. A personal space is not a
   * scope — narrowing to it is what "My home" already means, and listing it twice would
   * make the row look like it filters by place when it filters by whose study.
   */
  const sharedSpaces = useMemo(
    () =>
      [...(navigation.data?.spaces ?? []), ...(navigation.data?.memberOfSpaces ?? [])]
        .filter((space) => space.type && space.type !== 'personal')
        .filter(
          (space, i, all) => all.findIndex((other) => other.id === space.id) === i,
        ),
    [navigation.data],
  );

  /*
   * Whose study this day is of — including one room's, which is a scope and not a place.
   *
   * These spaces were taken out of here once, on the reasoning that the switcher is the
   * app's one control for "which space" and a second one could disagree with it out loud:
   * the toolbar saying My Home over a sheet showing Young Adults. That removal named its own
   * cost — "you can no longer see one space's day-by-day trail" — and the cost is the part
   * that turned out to matter. A space's hub shows its recent work; nothing else stacks it
   * by day, which is the whole thing Activity is for.
   *
   * The disagreement was never really one, because the two controls answer different
   * questions and each says which it is answering. The switcher says where you *are* — the
   * place whose surface this is. This chip says whose study the sheet is showing, and takes
   * the space's own name and colour tile when that is a space, so the sheet describes itself
   * rather than leaving the toolbar to be read as describing it.
   *
   * "All" first because it is the default and the widest; "My home" next because it is the
   * only other scope about a person rather than a place. Spaces group under a heading so a
   * long list stays readable — the menu's own grouping, not a second idea.
   *
   * Still nothing at all when someone shares no spaces: every option would then describe the
   * same day, and a filter with one outcome is furniture.
   */
  const scopeOptions = useMemo<ProtoSelectOption<string>[]>(() => {
    if (sharedSpaces.length === 0) return [];
    return [
      { value: 'all', label: 'All activity', triggerLabel: 'All', icon: <ProtoLayersMark /> },
      {
        value: 'home',
        label: 'My home only',
        triggerLabel: 'My home',
        icon: <ProtoHouseIcon size={13} />,
      },
      ...sharedSpaces.map((space) => ({
        value: `space:${space.id}`,
        label: space.title,
        group: 'Spaces',
        /* The space's own colour tile — how someone finds their space in a list before they
           have read a single name. Same mark the note destination picker uses, so the two
           menus of the same spaces look like the same spaces. */
        icon: (
          <span className="proto-space-dot-anchor">
            <ProtoSpaceMenuIcon color={space.color || 'paper'} />
            {/* The switcher's dot, on the same space: this list is the other place someone
                goes looking for "which of my spaces has something new". Never "active" here —
                Activity stands in My Home, so no listed space is the one you are in. */}
            {spaceHasUnseenActivity(space, false) ? (
              <span className="proto-space-switcher-dot" aria-hidden />
            ) : null}
          </span>
        ),
      })),
    ];
  }, [sharedSpaces]);

  // `now` is read once per render pass, not per item: day labels have to agree with each
  // other, and "Today" computed twice across a midnight boundary would disagree.
  const days = useMemo(() => buildStudyFeedDays(items, new Date()), [items]);

  /*
   * The greeting's week. The feed loads by page, not by week, so for a busy reader the first
   * page can stop short of seven days back; until it reaches, those days are unknown rather than
   * rest days, and a couple more pages are fetched to cover them (bounded, so a sparse history
   * never pages forever).
   */
  const weekStrip = useMemo(
    () => buildWeekStrip(days, new Date(), { hasOlder: Boolean(hasNextPage) }),
    [days, hasNextPage],
  );
  const weekPagesFetched = useRef(0);
  useEffect(() => {
    if (!weekStripNeedsOlder(weekStrip) || !hasNextPage || isFetchingNextPage) return;
    if (weekPagesFetched.current >= 3) return;
    weekPagesFetched.current += 1;
    void fetchNextPage();
  }, [weekStrip, hasNextPage, isFetchingNextPage, fetchNextPage]);

  /*
   * What the reader came back to, bucketed the same way the days are. Local, because the server
   * sends timestamps and only this side knows the zone.
   */
  const reviewSubjectsForDay = useMemo(() => {
    const byDay = new Map<string, ReturnType<typeof reviewDaySubjects>>();
    for (const [dayKey, answers] of reviewAnswersByDay(reviewAnswers)) {
      byDay.set(dayKey, reviewDaySubjects(answers));
    }
    return byDay;
  }, [reviewAnswers]);

  /** Index into `days`, newest first. 0 is today. */
  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, Math.max(0, days.length - 1));
  const day = days[safeIndex];

  /*
   * A reminder tap names the row it is about, and this surface has to be showing the sheet that
   * holds it. Both, together: the Suggested band lives on today's sheet with no space scope, so
   * arriving from the notification while paged back — or narrowed to a shared space — would land
   * on a page that has no passage row to reveal.
   */
  const showToday = useCallback(() => {
    setIndex(0);
    setScope(STUDY_FEED_SCOPE_ALL);
  }, []);
  useTodaysPassageFocus({ ready: !isPending && home.contentReady, showToday });

  const goBack = useCallback(() => {
    setIndex((i) => {
      /*
       * Reaching the end of what is loaded asks for more rather than stopping. The stack
       * only reaches as far back as the pages fetched, so without this the oldest sheet is
       * a wall with older study visibly behind it.
       */
      if (i + 1 >= days.length - 1 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
      return Math.min(i + 1, Math.max(0, days.length - 1));
    });
  }, [days.length, fetchNextPage, hasNextPage, isFetchingNextPage]);

  const goForward = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  /*
   * Jumping to a date the stack has not fetched yet.
   *
   * A date inside the loaded run is just an index. A date behind it does not exist yet and
   * cannot be conjured — pages only go backwards — so the request is held and the effect below
   * pulls one page at a time until the run reaches it. Holding it in state rather than looping
   * inline is what keeps that a sequence of ordinary renders instead of an await loop that
   * would have to know when to give up.
   */
  const [pendingJumpKey, setPendingJumpKey] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingJumpKey) return;
    /* A scope change arms this before the new scope's first page has arrived; resolving against
       the one-sheet placeholder would settle on today and throw the date away. */
    if (isPending) return;
    const step = studyFeedJumpStep({ days, targetDayKey: pendingJumpKey, hasMore: Boolean(hasNextPage) });
    if (step.action === 'fetch') {
      if (!isFetchingNextPage) void fetchNextPage();
      return;
    }
    if (step.action === 'jump' || step.action === 'settle') setIndex(step.index);
    setPendingJumpKey(null);
  }, [pendingJumpKey, days, hasNextPage, isFetchingNextPage, fetchNextPage, isPending]);

  /*
   * Changing whose study the sheet shows keeps the date you were reading.
   *
   * It used to go back to today — and a space scope then jumped on to that space's newest day —
   * on the reasoning that a narrower scope has fewer days, so the old index pointed somewhere
   * arbitrary. But the stack is continuous from today (rest days included), so a date means the
   * same sheet in every scope; only how far back each scope has *loaded* differs. Carrying the
   * date rather than the index, and letting the jump page back until it is loaded, answers the
   * question the reader was actually asking: what did this day look like for them instead.
   */
  const changeScope = useCallback(
    (next: StudyFeedScope) => {
      if (safeIndex > 0 && day) setPendingJumpKey(day.dayKey);
      setScope(next);
    },
    [safeIndex, day],
  );

  /* Jumping straight to a depth still has to ask for more, the same way stepping one day
     did — the edges are the way back now, so the fetch has to travel with them. */
  const jumpTo = useCallback(
    (next: number) => {
      if (next >= days.length - 1 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
      setIndex(Math.min(next, Math.max(0, days.length - 1)));
    },
    [days.length, fetchNextPage, hasNextPage, isFetchingNextPage],
  );

  /* Arrow keys step the stack, so a keyboard reader is not forced through every row of a
     sheet to reach the day behind it. Ignored while typing — on this surface that means the
     Library panel's search or another search field — and whenever focus sits in something
     else that owns the arrows: the Library panel's lists, a menu, a dialog. A key one of those
     already handled (`defaultPrevented`) is theirs too, or the day flips behind the menu. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (
        target?.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], #proto-library-panel, .proto-library-sheet',
        )
      ) {
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        goBack();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        goForward();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goBack, goForward]);

  /**
   * Where a moment goes when it is opened.
   *
   * A passage opens the reader; everything else that names a note opens that note. Reading
   * Activity never stamps anything — the note's own visit tracking takes over once it opens,
   * which is the only place a visit is a real event.
   */
  const openMoment = useCallback(
    (item: StudyFeedItem) => {
      if (item.kind === 'passage-read') {
        navigate({
          to: prototypeReadRouteTo(),
          params: { book: item.book, chapter: String(item.chapters[0] ?? 1) },
        });
        return;
      }

      if (item.kind === 'highlight-scripture' && item.reference) {
        const match = /^(.+?)\s+(\d+)/.exec(item.reference);
        if (match) {
          navigate({
            to: prototypeReadRouteTo(),
            params: { book: match[1], chapter: match[2] },
            search: { ref: item.reference },
          });
          return;
        }
      }

      const noteId = studyFeedItemNoteId(item);
      if (!noteId) return;

      navigate({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(noteId) },
        // Spread the list-nav base rather than building a search object: dropping it drops
        // `space`, and a note reachable only through a shared space 404s without it.
        search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH },
      });
    },
    [navigate],
  );

  // The shell's own waiting vocabulary. A skeleton here would be a second one for the same
  // wait, and the dots already answer it everywhere else a pane loads.
  /*
   * Getting started leads the day, once a day.
   *
   * The checklist stays until it is dismissed or finished, so what "each day" buys is where
   * it sits: first thing on a day you have not seen it, and below the day's offers after
   * that. Decided once per mount rather than watched, so the position cannot change under
   * someone mid-read — a fresh visit is what moves it, which is also when a new day starts.
   */
  const [onboardingLeads] = useState(() => !onboardingHasLedToday());
  useEffect(() => {
    if (safeIndex === 0 && onboardingLeads) markOnboardingLedToday();
  }, [safeIndex, onboardingLeads]);

  /*
   * A row pressed from the toolbar's checklist, anywhere in the app, arrives here.
   *
   * Performed on arrival rather than at the press, because this is the only place that knows
   * what each step means — see `onboarding-step-handoff.ts`.
   *
   * **Above the early returns below, and it has to be.** This first sat next to the code that
   * uses it, past the loading branch — so on the first render the hook was not called and on
   * the second it was, which is "Rendered more hooks than during the previous render" and takes
   * the whole page down. It only showed up for members, because a guest renders
   * `PrototypeGuestHome` and never reaches this file.
   *
   * It still waits for `contentReady`, because `handleOnboardingStep` needs the data those
   * queries carry — hence the readiness check *inside* the effect rather than a return above
   * it. The `take` is on the far side of that check too: consuming the handoff while the page
   * could not act on it would swallow the request silently.
   */
  const onboardingHandoffDone = useRef(false);
  useEffect(() => {
    if (onboardingHandoffDone.current) return;
    if (isPending || !home.contentReady) return;
    onboardingHandoffDone.current = true;
    const pending = takeOnboardingStep();
    if (pending) home.handleOnboardingStep(pending);
    // `home` is a fresh object each render; the ref above is what makes this run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPending, home.contentReady]);

  /*
   * One presentation, not a trickle. `home.contentReady` is the sidebar's own gate — every
   * query the greeting, Continue and Suggested draw from has settled, or the 2.5s deadline
   * inside the hook has called it. Without it this page painted the moment the feed landed
   * and then grew a row at a time as fingerprints, threads and highlights each arrived —
   * the exact jumping the gate's comment describes curing on Home, reproduced here because
   * Activity gated on the feed alone.
   *
   * The feed snapshot keeps its value: the feed fetch no longer sits anywhere on this
   * gate's critical path, so the wait is only ever the aux queries, bounded by the deadline.
   */
  /*
   * The compose prompt's lines, from what this page already loaded — the day, the chapter
   * you are in, what you keep returning to, today's passage. See `buildFeedComposePrompts`.
   * Above the early returns below: a hook after them runs on some renders and not others.
   */
  const composeLead = home.lead;
  /*
    Their own service, so a Saturday-vigil or Sunday-evening congregant is not asked about "this
    morning's sermon". The church feed query is the one Today's church rows already run (same key),
    so this only adds the choice read, and only for someone with a church.
  */
  const { data: composeChurchFeed } = useChurchFeed({ limit: HOME_FEED_LIMIT });
  const { data: composeServiceChoice } = useChurchServiceChoice({
    enabled: Boolean(composeChurchFeed?.connected),
  });
  const composeService = composeServiceChoice?.choice ?? null;
  const composePrompts = useMemo(
    () =>
      buildFeedComposePrompts({
        now: new Date(),
        noteCount: home.countForLogic,
        continueReading: home.continueReadingSuggestion
          ? {
              book: home.continueReadingSuggestion.book,
              chapter: home.continueReadingSuggestion.chapter,
            }
          : null,
        passage: home.votd
          ? { reference: home.votd.reference, acted: home.votd.actedToday === true }
          : null,
        trendLabel: home.recallTrendGreeting?.parts.labels[0] ?? null,
        leadThreadTitle: composeLead?.kind === 'thread' ? composeLead.thread.title : null,
        service: composeService
          ? { dayOfWeek: composeService.dayOfWeek, startTime: composeService.startTime }
          : null,
      }),
    [
      home.countForLogic,
      home.continueReadingSuggestion,
      home.votd,
      home.recallTrendGreeting,
      composeLead,
      composeService,
    ],
  );

  /* Only when there is nothing to show: a later page failing keeps the days already here. An
     empty sheet after a failed load would claim you have done nothing, which is worse than
     saying the load failed. */
  if (isError && items.length === 0) {
    return (
      <PrototypePaneEmptyState
        icon="circle-exclamation"
        role="alert"
        title="Couldn't load your study"
        description="Check your connection and try again."
        action={{ label: 'Try again', onClick: () => void refetch() }}
      />
    );
  }

  if (isPending || !home.contentReady) {
    return <ProtoSpaceLoading label="Loading your study" />;
  }

  if (!day) {
    return (
      <div className="proto-feed proto-feed--empty">
        <p className="proto-feed__empty">
          Your study will gather here — what you read, what you write, and what you want to come
          back to.
        </p>
      </div>
    );
  }

  const summary = summarizeStudyFeedDay(day.parts.flatMap((part) => part.items), {
    isToday: safeIndex === 0,
    partsCount: day.parts.length,
    revisited: reviewSubjectsForDay.get(day.dayKey) ?? null,
  });
  /*
   * The room this sheet is of, when it is of one.
   *
   * Everything below keyed off it is the same idea: under a space scope this sheet belongs to
   * the space, so the surfaces that are about *you* step aside. The greeting, Home's own
   * sections and the getting-started dock are all personal — printed under "Family" they read
   * as the filter having been ignored, which is precisely how this looked before.
   */
  const scopedSpace =
    scope.kind === 'space'
      ? sharedSpaces.find((space) => space.id === scope.spaceId) ?? null
      : null;
  /** Not one day empty but the whole room — a fact about the space, not about a Tuesday. */
  const scopeNeverHadAnything = Boolean(scopedSpace) && days.every((d) => d.isEmpty);
  const showGreeting =
    safeIndex === 0 && greeting.ready && home.countForLogic > 0 && !scopedSpace;




  /*
   * The day's tally as a sentence fragment rather than a paragraph, so it can either join
   * the greeting or stand as its own.
   *
   * The template literals are deliberate: JSX turns a line break between the last chip and
   * the full stop into a text node, leaving the period floating.
   */
  /*
   * The named subject opens where it lives: a passage in the reader, anything else in the
   * library. A reference that will not parse simply does not navigate rather than guessing.
   */
  const openRevisited = (label: string) => {
    const route = readerRouteForReference(label);
    if (route) void navigate(landAgain(route));
    else openLibraryPanel({ tab: 'notes', drill: null });
  };

  /*
   * A day whose only record is the reviews has no stats to list, and "Today  so far." is what
   * the counting sentence collapses to when there is nothing to count. On those days the clause
   * carries the sentence on its own.
   */
  const summarySentence = summary ? (
    summary.stats.length === 0 && summary.revisited ? (
      <>
        {`${summary.lead} `}
        {summary.revisited.named.map((name, index) => (
          <span key={name}>
            {index > 0 ? ' and ' : ''}
            {/* The span is load-bearing, not tidiness. A bare text node directly inside this
                backdrop-filter button gets composited into the blurred, half-transparent glass
                layer and paints greyer and lighter than the same text in a child element, which
                is painted as its own box on top. `.proto-home-greeting__chip` always had the
                span; these did not, and read as dark grey beside it at an identical computed
                colour. Same shape on every stat chip below. */}
            <button
              type="button"
              className="proto-glass-surface proto-feed-sheet__stat"
              aria-label={`Open ${name}`}
              onClick={() => openRevisited(name)}
            >
              <span>{name}</span>
            </button>
          </span>
        ))}
        {`${summary.revisited.tail}.`}
      </>
    ) : (
    <>
      {`${summary.lead} `}
      {summary.stats.map((stat, i) => (
        <span key={stat.key}>
          {i > 0 ? (i === summary.stats.length - 1 ? ' and ' : ', ') : ''}
          <button
            type="button"
            className="proto-glass-surface proto-feed-sheet__stat"
            aria-label={`Browse ${stat.label}`}
            onClick={() => openLibraryPanel({ tab: STAT_TAB[stat.key], drill: null })}
          >
            <span>{stat.label}</span>
          </button>
        </span>
      ))}
      {summary.focus ? (
        <>
          {', mostly in '}
          <button
            type="button"
            className="proto-glass-surface proto-feed-sheet__stat"
            aria-label={`Browse ${summary.focus}`}
            onClick={() => libraryNav.openScriptureBook(bookOrderFor(summary.focus!))}
          >
            <span>{summary.focus}</span>
          </button>
        </>
      ) : null}
      {`${summary.tail}.`}
      {summary.revisited ? (
        <>
          {` ${summary.revisited.lead} `}
          {summary.revisited.named.map((name, index) => (
            <span key={name}>
              {index > 0 ? ' and ' : ''}
              <button
                type="button"
                className="proto-glass-surface proto-feed-sheet__stat"
                aria-label={`Open ${name}`}
                onClick={() => openRevisited(name)}
              >
                <span>{name}</span>
              </button>
            </span>
          ))}
          {`${summary.revisited.tail}.`}
        </>
      ) : null}
    </>
    )
  ) : null;

  const edges = days.slice(safeIndex + 1, safeIndex + 1 + MAX_EDGES);
  /*
   * The edges are the way back now, so the bottom of the pile carries what the "Earlier"
   * button used to, plus two ways a pile can genuinely end — see `studyFeedTrailEndEdge`.
   *
   * The origin edge is a real beginning: not a button, since there is nowhere further to go
   * and a control that does nothing when pressed is a worse answer than a label that never
   * invited the press. The locked edge is not a beginning at all — study happened before it,
   * kept, just not shown — so it gets a door rather than a fact, in the origin edge's exact
   * slot, so the stack's shape never tells the reader in advance which one they are about to
   * meet.
   */
  const trailEndEdge = studyFeedTrailEndEdge({ hasEdgesAhead: edges.length > 0, hasNextPage, lockedBefore });
  const showFetchEdge = trailEndEdge === 'fetch';
  const showOriginEdge = trailEndEdge === 'origin';
  const showLockedEdge = trailEndEdge === 'locked';
  // The real count of what the free window is hiding, when there is one — "42 earlier · Plus".
  const lockedEdgeCaption =
    lockedEdgeLabel(historyWindow.status?.hiddenCount, historyWindow.status?.hiddenCapped) ??
    STUDY_FEED_LOCKED_EDGE_LABEL;


  return (
    <div className="proto-feed">
      <div className="proto-feed-stack">
        {/* Deepest edge first, so the nearest day sits closest to the sheet. */}
        <div className="proto-feed-stack__edges">
          {[...edges].reverse().map((behind, i) => {
            const depth = edges.length - i;
            return (
              <button
                key={behind.dayKey}
                type="button"
                className="proto-feed-stack__edge"
                style={{ '--edge-depth': depth } as CSSProperties}
                onClick={() => jumpTo(safeIndex + depth)}
                aria-label={`Show ${behind.label}`}
              >
                <span className="pds-caption proto-feed-stack__edge-label">{behind.label}</span>
              </button>
            );
          })}
          {showFetchEdge ? (
            <button
              type="button"
              className="proto-feed-stack__edge proto-feed-stack__edge--fetch"
              style={{ '--edge-depth': 1 } as CSSProperties}
              onClick={goBack}
              disabled={isFetchingNextPage}
              aria-label="Show earlier days"
            >
              <span className="pds-caption proto-feed-stack__edge-label">
                {isFetchingNextPage ? 'Loading…' : 'Earlier'}
              </span>
            </button>
          ) : null}
          {showOriginEdge ? (
            <div
              className="proto-feed-stack__edge proto-feed-stack__edge--origin"
              style={{ '--edge-depth': 1 } as CSSProperties}
            >
              <span className="pds-caption proto-feed-stack__edge-label">
                Your study begins here · {day.dateLabel}
              </span>
            </div>
          ) : null}
          {showLockedEdge ? (
            <button
              type="button"
              className="proto-feed-stack__edge proto-feed-stack__edge--locked"
              style={{ '--edge-depth': 1 } as CSSProperties}
              onClick={() => navigate({ to: '/upgrade' })}
              aria-label={STUDY_FEED_LOCKED_EDGE_ARIA_LABEL}
            >
              <span className="pds-caption proto-feed-stack__edge-label">
                {lockedEdgeCaption}
              </span>
            </button>
          ) : null}
        </div>

        <article className="proto-feed-sheet">
          <header className="proto-feed-sheet__head">
            <div className="proto-feed-sheet__title">
              <h2 className="proto-feed-sheet__day">{day.label}</h2>
              <PrototypeStudyFeedDateJump
                dateLabel={day.dateLabel}
                dayKey={day.dayKey}
                /*
                 * The floor is only real once there is nothing left to fetch.
                 *
                 * Using the oldest *loaded* sheet would have been wrong in a way that quietly
                 * removed the feature: it would grey out every date the stack has not reached
                 * yet, which is precisely the set of dates the deep-fetch exists to reach. So
                 * while pages remain, anything back to `JUMP_FLOOR_KEY` is selectable and the
                 * jump pulls until it arrives; once the feed is fully loaded the oldest sheet
                 * genuinely is the floor, and offering earlier days would promise sheets that
                 * cannot exist.
                 */
                earliestDayKey={hasNextPage ? JUMP_FLOOR_KEY : days[days.length - 1]?.dayKey}
                todayKey={days[0]?.dayKey ?? day.dayKey}
                onPick={setPendingJumpKey}
              />
            </div>
            <div className="proto-feed-sheet__controls">
              {/*
                * One trigger and a menu, not a row of chips.
                * Eight chips wrapped to two lines and turned the top of the sheet into a
                * toolbar — and this app has a settled answer for choosing one of a list
                * (`ProtoSelectMenu`: a trigger plus a portaled menu of radio rows), used by
                * the space switcher, the list picker and the planner's scopes. A ninth
                * hand-rolled variant is how those four drifted apart in the first place.
                */}
              {scopeOptions.length > 1 ? (
                <ProtoSelectMenu
                  value={serializeStudyFeedScope(scope)}
                  options={scopeOptions}
                  onChange={(next) => changeScope(parseStudyFeedScope(next))}
                  label="Whose study to show"
                  className="proto-feed-sheet__scope"
                  menuClassName="proto-note-destination"
                  filterPlaceholder="Filter spaces…"
                />
              ) : null}
              {/*
                * The way back toward today, at the end of the row and pointing that way.
                *
                * It was a back tile in the leading slot with a left caret, borrowed from the
                * sidebar's drilldowns — and in a drilldown that is exactly right. In a stack
                * of days it lied twice over: the caret pointed the way the pile's own edges
                * go, which is *older*, and the position is where every other surface puts
                * "the thing before this". So the one control that moves you forward in time
                * wore the costume of the one that moves you back, and read as "previous day"
                * while doing the opposite.
                *
                * On the right, pointing right, after the filter. The edges above the sheet go
                * back; this goes on. Same mirror the reader's chapter piles use.
                *
                * It still steps one day rather than jumping to today: the stack is a pile you
                * flipped back through, and a control that skipped the whole way would lose
                * the days between. Absent at index 0, where there is nowhere newer to go.
                */}
              {/*
                * Straight back to today once you're two or more days back (Oct 2026). The arrow
                * still steps one day for flipping through; this is the way home from deep in
                * the pile, which used to be a tap per day. At one day back the arrow already
                * is the way to today, so this would only be a second button saying the same.
                */}
              {safeIndex > 1 ? (
                <button
                  type="button"
                  className="proto-sidebar-back-tile proto-feed-sheet__today"
                  onClick={() => jumpTo(0)}
                >
                  Today
                </button>
              ) : null}
              {safeIndex > 0 ? (
                <button
                  type="button"
                  className="proto-sidebar-back-tile proto-feed-sheet__forward"
                  onClick={goForward}
                  aria-label={`Forward to ${days[safeIndex - 1]?.label ?? 'today'}`}
                  title={`Forward to ${days[safeIndex - 1]?.label ?? 'today'}`}
                >
                  <Icon name="caret-right" size={16} aria-hidden />
                </button>
              ) : null}
            </div>
          </header>

          <div className="proto-feed-sheet__body">
            {/*
              * Today opens with the greeting the sidebar opens with — the same sentence, the
              * same chips, one component. Only today: it is written in the present tense
              * ("you keep coming back to Romans"), which is a claim about now, not about the
              * Tuesday you are flipping back to.
              *
              * `countForLogic > 0` skips the greeting's brand-new-account branch on purpose.
              * That copy welcomes someone into an empty library by naming sidebar lists to go
              * and fill — the wrong invitation on a surface whose own empty state already says
              * what will gather here.
              *
              * The day's tally rides in as the greeting's trailing clause rather than as its
              * own paragraph. Both sentences are about this same moment — who you are and
              * what you did today — and stacked as two blocks they read as two separate
              * announcements with a gap of nothing between them.
              */}
            {showGreeting ? (
              <PrototypeHomeGreeting
                notes={greeting.notes}
                countForLogic={home.countForLogic}
                hasMoreForLogic={home.hasMoreForLogic}
                lead={home.lead}
                /* A chip on a day sheet opens the Library panel at the thing it names.
                   This used to summon the sidebar instead, and the scripture chip could
                   only reach the list rather than the book — see `useLibraryPanelNav`. */
                nav={libraryNav}
                /* The week replaces today's tally in the greeting: the bars show the day
                   beside the six before it, which the sentence used to count out in chips. */
                week={weekStrip}
                onOpenTodaysPassage={openTodaysPassage}
              />
            ) : (
              /* A day you flipped back to has no greeting to join, so the tally stands
                 alone — the same sentence, just carrying the paragraph by itself. */
              summarySentence ? <p className="proto-feed-sheet__summary">{summarySentence}</p> : null
            )}

            {/* Today, unfiltered: the way to start writing, in words, on every visit — docked at
                the foot of the paper rather than inline, so scrolling never takes it away. A day
                you flipped back to or a single room's trail is not where a new note goes. */}
            {safeIndex === 0 && !scopedSpace && composeDockHostEl
              ? createPortal(
                  <>
                    {/* On a phone, what's new rides folded just above it — see the dock. */}
                    <OptionalChunkBoundary>
                      <Suspense fallback={null}>
                        <PrototypeFeatureCalloutDock />
                      </Suspense>
                    </OptionalChunkBoundary>
                    <PrototypeFeedComposePrompt prompts={composePrompts} />
                  </>,
                  composeDockHostEl,
                )
              : null}

            {/* Over everything when it is up: it is a question waiting on an answer. Raised as
                a dialog (a drawer on a phone) rather than inline at the top of the sheet, where
                it landed above wherever the reader was scrolled and the card they had just
                pressed seemed to do nothing. */}
            <PrototypeThreadProposalReview
              variant="sheet"
              homeSpaceId={homeSpaceId}
              canCreate
              resolveNoteRow={resolveProposalRow}
              prefetchNote={prefetchNoteRow}
              onOpenNote={openProposalNote}
              onDismiss={() => setSidebarThreadProposal(undefined)}
              onCreated={(repNoteId) => {
                setSidebarThreadProposal(undefined);
                libraryNav.openThread(threadClusterDrillSlug(repNoteId));
              }}
            />

            {/*
              * Today's offers as decks — what you were doing, the next question, what is
              * arriving — each one card high, so the record of the day itself starts about a
              * screen down instead of two. The getting-started checklist rides in the Pick up
              * deck, one step at a time, and only on today's sheet: a day you flipped back to
              * has no business asking you to go and read something.
              */}
            {safeIndex === 0 && greeting.ready && !scopedSpace ? (
              <PrototypeStudyFeedToday
                notes={greeting.notes}
                home={home}
                onboardingLeads={onboardingLeads}
                onStepAction={home.handleOnboardingStep}
              />
            ) : null}

            {day.isEmpty && scopedSpace && scopeNeverHadAnything ? (
              /*
               * A room that has never had anything in it is not a quiet Tuesday, and a single
               * grey line in the middle of an empty sheet reads as a page that failed to load.
               * The app's own empty state says what the surface is for. No action beside it:
               * `space/$spaceId` is a legacy route that redirects to Home, so the obvious button
               * would land the reader somewhere that is not the space it named.
               */
              <PrototypeListEmptyState
                iconName="user-group"
                title={`Nothing in ${scopedSpace.title} yet`}
                description="What gets shared there stacks up here, a day at a time."
              />
            ) : day.isEmpty ? (
              /* A quiet day inside a room that does have a trail stays a quiet line: the day
                 nav is right there, and a block this size on every rest day would be furniture. */
              <p className="proto-feed-sheet__rest">
                {scopedSpace
                  ? studyFeedScopedEmptyCopy(scopedSpace.title, false)
                  : studyFeedEmptyDayCopy(safeIndex === 0)}
              </p>
            ) : (
              day.parts.map((group) => (
                <PrototypeStudyFeedPart
                  key={group.part}
                  group={group}
                  onOpen={openMoment}
                  onIntent={prefetchMoment}
                />
              ))
            )}
          </div>

        </article>
      </div>
    </div>
  );
}
