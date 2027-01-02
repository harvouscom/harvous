/**
 * Home in Harvous 4: today's page, and the shelf beside it (canvas pages 10 C and 13 B).
 *
 * The same account, read by the same hooks as today's Home. Only built for the private test site;
 * see `src/lib/harvous-4.ts`.
 */
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { useUser } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo, prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { greetingForHour } from '@/utils/prototype-home-trends';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import { buildStudyFeedDays, studyFeedItemNoteId, type StudyFeedItem } from '@/utils/study-feed-items';
import { bookSlug } from '@/utils/bible-book-chapters';
import { useIsOffline } from '@/hooks/useIsOffline';
import { useLocalDay } from '../../hooks/useLocalDay';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { useChurchSermons } from '../../hooks/queries/useChurchSermons';
import { useNavigation } from '../../hooks/queries/useNavigation';
import { usePrototypeSpaceScriptureIndex } from '../../hooks/queries/usePrototypeSpaceScriptureIndex';
import { useOwnFolders } from '../../hooks/queries/useOwnFolders';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { useReadingPlans } from '../../hooks/queries/useReadingPlans';
import { useReviewInbox } from '../../hooks/queries/useReview';
import type { SpaceNoteRow } from '../../hooks/queries/useSpace';
import { useStudyFeed } from '../../hooks/queries/useStudyFeed';
import { parentForSpace } from '../../layouts/proto-location';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { selectHomeCards } from '../../lib/church-services';
import { useOrganizeApi } from '../../lib/prototype-organize-runner-store';
import { normalizePrototypeApiSpaceId } from '../../utils/prototype-space-api-id';
import { useLibraryPanelNav } from '../prototype/library-panel/use-library-panel-nav';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import ProtoSpaceLoading from '../prototype/ProtoSpaceLoading';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { useHomeSurfaceData } from '../prototype/use-home-surface-data';
import { useServiceNote } from '../prototype/use-service-note';
import { Screen, TopBar } from './Screen';
import FamilyShelf, { useFamilySpaceId } from './FamilyShelf';
import FirstLine from './FirstLine';
import { KEPT } from './Kept';
import NewNotebook, { type StartAt } from './NewNotebook';
import Library, { FinishedShelf } from './Finished';
import { LIBRARY, madeUp, splitFinished, useFinished } from './finished';
import Shelf, { Board, type OpenPlace } from './Shelf';
import { trying } from './try';
import { useGoToPlace } from './settings/useGoToPlace';
import Today, { type TodayGathering, type TodayLine } from './Today';
import { buildNotebooks, coverFor, FOLDERS_ON_SHELF, foldersToStand, whenLabel, type Notebook } from './shelf';
import { NOTEBOOK_PARAM } from './open-notebook';
import { groupNews, MAX_LINES, newsTitle, questionsLeft } from './today';

/** What Home is before it is ready: its own shapes, so nothing jumps when it arrives. */
function Bones() {
  return (
    <div className="h4-home h4-bones" role="status" aria-label="Opening">
      <div className="h4-home__today">
        <i className="h4-bones__hello" />
        <div className="h4-bones__page"><i /><i /><i /><i /></div>
      </div>
      <div className="h4-home__shelf">
        {[0, 1].map((row) => (
          <div key={row} className="h4-bones__row"><Board columns={BLANK.length}>{BLANK.map((n) => <i key={n} className="h4-bones__cover" />)}</Board></div>
        ))}
      </div>
    </div>
  );
}
const ChildHome = lazy(() => import('./ChildHome'));
const BLANK = [0, 1, 2, 3, 4, 5];

export default function Harvous4Home({ library = false }: { library?: boolean }) {
  const navigate = useNavigate();
  const { user } = useUser();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { openReviewDock, setSidebarThreadProposal } = useProtoShell();
  const switchToSpace = useSwitchToSpace();
  const libraryNav = useLibraryPanelNav();
  const organize = useOrganizeApi();
  const { openNote, takeNotes } = useServiceNote(homeSpaceId);
  const notes = useHomeNotes();
  const feed = useStudyFeed();
  const navigation = useNavigation();
  const threads = usePrototypeStudyThreads(homeSpaceId ?? undefined);
  const plans = useReadingPlans();
  const sermons = useChurchSermons();
  const review = useReviewInbox().data?.today ?? null;
  const scripture = usePrototypeSpaceScriptureIndex(homeSpaceId ?? undefined);
  const dayKey = useLocalDay();
  /* One "now" for the page, and a new one when the day changes. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [dayKey, sermons.data]);

  const openRow = useCallback(
    (row: SpaceNoteRow) =>
      void navigate({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(row.id) },
        search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH },
      }),
    [navigate],
  );

  const home = useHomeSurfaceData({
    homeSpaceId: homeSpaceId ?? '',
    notes: notes.notes,
    notesListPhase: !notes.ready ? 'loading' : notes.notes.length > 0 ? 'list' : 'empty',
    hasMoreNotes: notes.hasMoreNotes,
    noteTotal: notes.noteTotal ?? undefined,
    scriptureBooks: scripture.data ?? [],
    scriptureSettled: !scripture.isPending,
    activeNoteId: undefined,
    onOpenNote: openRow,
    onOpenHighlight: () => false,
    destinations: {
      proposeThread: setSidebarThreadProposal,
      createThread: organize?.openCreateThread ?? null,
      openThread: (id?: string) => (id ? libraryNav.openThread(id) : libraryNav.openList('threads')),
    },
  });

  const cards = useMemo(
    () =>
      sermons.data?.connected
        ? selectHomeCards(sermons.data.services, undefined, sermons.data.churchNow ?? null)
        : { church: null, contexts: [] },
    [sermons.data],
  );

  const folders = useOwnFolders().data;
  const finished = useFinished();
  const familySpace = useFamilySpaceId();
  const notebooks = useMemo(
    () =>
      buildNotebooks({
        navigation: navigation.data,
        threads: threads.data ?? [],
        plans: plans.data?.plans ?? [],
        folders: foldersToStand(folders ?? [], finished.when),
        gatherings: cards.contexts,
        noteCount: home.countForLogic,
        now,
      }),
    [navigation.data, threads.data, plans.data, folders, finished.when, cards, home.countForLogic, now],
  );

  const openSpace = useCallback(
    (space: { id: string; orgId?: string | null }) =>
      switchToSpace(normalizePrototypeApiSpaceId(space.id) ?? space.id, parentForSpace(space)),
    [switchToSpace],
  );
  const openNotebook = useCallback(
    ({ target }: Notebook) => {
      if (target.kind === 'space') openSpace(target.space);
      else if (target.kind === 'page') openNote(target.noteId);
      else {
        const notebook = target.kind === 'thread' ? target.threadId : target.kind === 'folder' ? target.id : 'year';
        void navigate({ to: prototypeHomeRouteTo(), search: { [NOTEBOOK_PARAM]: notebook } } as any);
      }
    },
    [navigate, openNote, openSpace],
  );

  /* The next group to meet, within the week. A church's Sunday is a line below, not the strip. */
  const gathering = useMemo<TodayGathering | null>(() => {
    for (const { source, service } of cards.contexts) {
      const when = whenLabel({ date: service.serviceDate, time: service.serviceTime ?? null }, now);
      if (!when) continue;
      return {
        cover: coverFor(source.color, source.spaceId),
        when,
        passage: service.reference ?? service.title,
        written: Boolean(service.viewerNoteId),
        onWrite: () => takeNotes(service),
      };
    }
    return null;
  }, [cards, now, takeNotes]);

  const lines: TodayLine[] = [];
  const draft = home.continueNote && !home.continueIsActive ? home.continueNote : null;
  if (draft) {
    lines.push({
      id: 'writing', icon: 'pen-to-square', meta: 'Keep writing', onOpen: () => openRow(draft),
      title: stripServerAutoUntitledNoteTitleForDisplay(draft.title?.trim() ?? '') || 'New note',
    });
  }
  if (review && review.goal > review.answered) {
    const left = review.goal - review.answered;
    lines.push({
      id: 'review', ring: { left, done: review.answered / review.goal }, title: questionsLeft(left), meta: 'Review',
      onOpen: () => openReviewDock(),
    });
  }
  for (const news of groupNews(feed.items)) {
    lines.push({
      id: `news-${news.spaceId}`, icon: 'user-group', title: newsTitle(news.names), meta: news.spaceTitle,
      onOpen: () => {
        const space = notebooks.find((n) => n.id === news.spaceId)?.target;
        if (news.pages > 1 && space?.kind === 'space') openSpace(space.space);
        else openNote(news.noteId);
      },
    });
  }
  const church = cards.church;
  const churchWhen = church
    ? whenLabel({ date: church.serviceDate, time: church.serviceTime ?? church.serviceTimes?.[0] ?? null }, now)
    : null;
  if (church && churchWhen) {
    lines.push({
      id: 'church', icon: 'church', title: church.title, meta: `Your church, ${churchWhen}`,
      onOpen: () => takeNotes(church),
    });
  }
  const step = plans.data?.plans.find((plan) => plan.currentNoteId);
  if (step) {
    lines.push({
      id: 'plan', icon: 'layer-group', title: step.currentNoteTitle || 'Next step', meta: step.title,
      onOpen: () => openNote(step.currentNoteId!),
    });
  }
  const reading = home.continueReadingSuggestion;
  if (reading) {
    lines.push({
      id: 'reading', icon: 'book-open', title: `${reading.book} ${reading.chapter}`, meta: 'Keep reading',
      onOpen: home.openContinueReading,
    });
  }

  const days = useMemo(() => buildStudyFeedDays(feed.items, now), [feed.items, now]);
  const [starting, setStarting] = useState<StartAt | null>(null);
  const [index, setIndex] = useState(0);
  const at = Math.min(index, Math.max(0, days.length - 1));
  const turnTo = (next: number) => {
    if (next >= days.length - 2 && feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
    setIndex(Math.min(next, days.length - 1));
  };

  const openMoment = (item: StudyFeedItem) => {
    if (item.kind === 'passage-read') {
      void navigate({
        to: prototypeReadRouteTo(),
        params: { book: bookSlug(item.book), chapter: String(item.chapters[0] ?? 1) },
      });
      return;
    }
    const noteId = studyFeedItemNoteId(item);
    if (noteId) openNote(noteId);
  };

  const firstName = user?.firstName?.trim() ?? '';
  const ready = home.contentReady && !feed.isPending && finished.settled;

  const keep = (show: string) => void navigate({ to: prototypeHomeRouteTo(), search: { [NOTEBOOK_PARAM]: KEPT, show } } as any);
  const offline = useIsOffline();
  const { toPage } = useGoToPlace();
  const tryFirst = trying('first-day');
  const firstDay = tryFirst || (ready && notes.ready && notes.notes.length === 0 && !folders?.length);
  const isFamily = ({ target }: Notebook) => target.kind === 'space' && Boolean(familySpace) && normalizePrototypeApiSpaceId(target.space.id) === normalizePrototypeApiSpaceId(familySpace!);
  const { open: standing, done } = splitFinished(notebooks.filter((n) => !isFamily(n)), finished.when);
  const tryDone = trying('finished');
  const finishedOnes = tryDone ? madeUp(now) : done;
  const shelf = tryFirst ? notebooks.filter((n) => n.target.kind === 'all-notes').map((n) => ({ ...n, pages: 0, line: 'Nothing yet' })) : standing;
  /* Until three notebooks stand here, the shelf shows what else could. */
  const places: OpenPlace[] = [];
  if (shelf.length < 3) {
    const has = (kind: Notebook['who']['kind']) => shelf.some((n) => n.who.kind === kind);
    if (!has('people')) {
      places.push({ id: 'friend', icon: 'user-group', title: 'With a friend', line: 'Send one link', onOpen: () => setStarting('together') });
    }
    if (!has('church')) {
      places.push({ id: 'church', icon: 'church', title: 'From church', line: 'Find yours', onOpen: () => toPage('church', false) });
    }
    places.push({ id: 'study', icon: 'plus', title: 'A new study', line: 'Pick a book', onOpen: () => setStarting('start') });
  }

  if (trying('child')) return <Suspense fallback={null}><ChildHome /></Suspense>;
  if (library) {
    return ready ? (
      <Library done={finishedOnes} onOpen={(n) => (tryDone ? undefined : openNotebook(n))} onHome={() => void navigate({ to: prototypeHomeRouteTo() })} />
    ) : (
      <Screen><TopBar onHome={() => void navigate({ to: prototypeHomeRouteTo() })} /></Screen>
    );
  }

  return (
    <Screen>
      <TopBar />
      {!ready || !days[at] ? (
        offline ? <ProtoSpaceLoading /> : <Bones />
      ) : (
        <div className="h4-home">
          <div className="h4-home__today">
            <h1 className={`h4-hello${firstDay ? ' h4-hello--first' : ''}`}>
              {firstDay ? 'Welcome' : greetingForHour(now.getHours())}
              {firstName ? `, ${firstName}` : ''}.
            </h1>
            {firstDay ? <p className="h4-hello__line">Start with one line.</p> : null}
            <Today
              day={days[at]}
              behind={firstDay ? [] : days.slice(at + 1, at + 3)}
              isToday={at === 0}
              onTurn={(back) => turnTo(at + back)}
              onToday={() => setIndex(0)}
              endEdge={
                firstDay ? null : feed.hasNextPage ? (
                  <button
                    type="button"
                    className="h4-today__edge h4-today__edge--1"
                    onClick={() => void feed.fetchNextPage()}
                  >
                    Earlier
                  </button>
                ) : feed.lockedBefore ? (
                  <button
                    type="button"
                    className="h4-today__edge h4-today__edge--1"
                    onClick={() => void navigate({ to: '/upgrade' })}
                  >
                    Earlier days are in Plus
                  </button>
                ) : null
              }
              gathering={tryFirst ? null : gathering}
              votd={home.votd ?? null}
              homeSpaceId={homeSpaceId}
              notes={notes.notes}
              lines={firstDay ? [] : lines.slice(0, MAX_LINES)}
              firstLine={firstDay ? <FirstLine homeSpaceId={homeSpaceId} reference={home.votd?.reference ?? null} /> : null}
              onOpenMoment={openMoment}
            />
          </div>
          <div className="h4-home__shelf">
            <Shelf
              notebooks={shelf}
              places={places}
              scriptureBooks={scripture.data ?? []}
              now={now}
              onOpen={openNotebook}
              onNew={() => setStarting('start')}
            />
            {tryFirst ? null : (
              <FinishedShelf
                done={finishedOnes} onOpen={(n) => (tryDone ? undefined : openNotebook(n))}
                onAll={() => void navigate({ to: prototypeHomeRouteTo(), search: { [NOTEBOOK_PARAM]: LIBRARY, ...(tryDone ? { try: 'finished' } : {}) } } as any)}
              />
            )}
            {tryFirst ? null : <FamilyShelf ours={notebooks.find(isFamily) ?? null} now={now} onOpen={openNotebook} />}
            <footer className="h4-foot">
              <button type="button" onClick={() => keep('notes')}>All notes</button>
              {(folders?.length ?? 0) > FOLDERS_ON_SHELF ? (
                <button type="button" onClick={() => libraryNav.openList('folders')}>All folders</button>
              ) : null}
              <button type="button" onClick={() => keep('highlights')}>Highlights</button>
              <button type="button" onClick={() => keep('resources')}>Resources</button>
            </footer>
          </div>
        </div>
      )}
      {starting ? <NewNotebook startAt={starting} onClose={() => setStarting(null)} /> : null}
    </Screen>
  );
}
