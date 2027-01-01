/**
 * Home in Harvous 4: today's page, and the shelf beside it (canvas pages 10 C and 13 B).
 *
 * The same account, read by the same hooks as today's Home. Only built for the private test site;
 * see `src/lib/harvous-4.ts`.
 */
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useUser } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeNoteRouteTo, prototypeReadRouteTo, prototypeSettingsRouteTo } from '@/lib/prototype-path';
import { resolveClerkProfileImageUrl } from '@/utils/clerk-profile-image';
import { greetingForHour } from '@/utils/prototype-home-trends';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import { buildStudyFeedDays, studyFeedItemNoteId, type StudyFeedItem } from '@/utils/study-feed-items';
import { bookSlug } from '@/utils/bible-book-chapters';
import { useLocalDay } from '../../hooks/useLocalDay';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useShellModeNav } from '../../hooks/useShellModeNav';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { useChurchSermons } from '../../hooks/queries/useChurchSermons';
import { useNavigation } from '../../hooks/queries/useNavigation';
import { usePrototypeSpaceScriptureIndex } from '../../hooks/queries/usePrototypeSpaceScriptureIndex';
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
import Shelf from './Shelf';
import Today, { type TodayGathering, type TodayLine } from './Today';
import { buildNotebooks, coverFor, whenLabel, type Notebook } from './shelf';
import { groupNews, MAX_LINES, newsTitle, questionsLeft } from './today';
import './harvous-4.css';

const ROUTE_CLASS = 'harvous-4-home';
const shortcut = (name: string) => window.dispatchEvent(new CustomEvent(name));

function TopBar({ name, photo }: { name: string; photo: string | null }) {
  const navigate = useNavigate();
  const { openReader } = useShellModeNav();
  const search = () => shortcut('prototypeShortcutOpenCommandPalette');
  return (
    <header className="h4-bar">
      <nav className="h4-places" aria-label="Harvous">
        <span className="h4-places__here" aria-current="page" title="Home">
          <Icon name="house" size={16} />
        </span>
        <button type="button" onClick={openReader} aria-label="Bible" title="Bible">
          <Icon name="book-open" size={16} />
        </button>
        <button type="button" onClick={() => shortcut('prototypeShortcutNewNote')} aria-label="Write" title="Write">
          <Icon name="pen-to-square" size={16} />
        </button>
      </nav>
      <div className="h4-bar__end">
        <button type="button" className="h4-search" onClick={search} aria-label="Search">
          <Icon name="magnifying-glass" size={14} />
          <span>Search</span>
        </button>
        <button
          type="button"
          className="h4-you"
          aria-label="Settings"
          style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
          onClick={() => void navigate({ to: prototypeSettingsRouteTo() })}
        >
          {photo ? null : name.charAt(0).toUpperCase() || '?'}
        </button>
      </div>
    </header>
  );
}

export default function Harvous4Home() {
  /* The page brings its own bar, so the shell's steps aside while it is up. */
  useLayoutEffect(() => {
    document.documentElement.classList.add(ROUTE_CLASS);
    return () => document.documentElement.classList.remove(ROUTE_CLASS);
  }, []);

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

  const notebooks = useMemo(
    () =>
      buildNotebooks({
        navigation: navigation.data,
        threads: threads.data ?? [],
        plans: plans.data?.plans ?? [],
        gatherings: cards.contexts,
        noteCount: home.countForLogic,
        now,
      }),
    [navigation.data, threads.data, plans.data, cards, home.countForLogic, now],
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
      else if (target.kind === 'thread') libraryNav.openThread(target.threadId);
      else libraryNav.openList('notes');
    },
    [libraryNav, openNote, openSpace],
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
  const ready = home.contentReady && !feed.isPending;

  return (
    <div className="h4">
      <div className="h4-scroll">
        <TopBar name={firstName} photo={resolveClerkProfileImageUrl(user)} />
        {!ready || !days[at] ? (
          <ProtoSpaceLoading />
        ) : (
          <div className="h4-home">
            <div className="h4-home__today">
              <h1 className="h4-hello">
                {greetingForHour(now.getHours())}
                {firstName ? `, ${firstName}` : ''}.
              </h1>
              <Today
                day={days[at]}
                behind={days.slice(at + 1, at + 3)}
                isToday={at === 0}
                onTurn={(back) => turnTo(at + back)}
                onToday={() => setIndex(0)}
                endEdge={
                  feed.hasNextPage ? (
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
                gathering={gathering}
                votd={home.votd ?? null}
                homeSpaceId={homeSpaceId}
                notes={notes.notes}
                lines={lines.slice(0, MAX_LINES)}
                onOpenMoment={openMoment}
              />
            </div>
            <div className="h4-home__shelf">
              <Shelf
                notebooks={notebooks}
                scriptureBooks={scripture.data ?? []}
                now={now}
                onOpen={openNotebook}
                onNew={() => organize?.openCreateThread()}
              />
              <footer className="h4-foot">
                <button type="button" onClick={() => libraryNav.openList('notes')}>All notes</button>
                <button type="button" onClick={() => libraryNav.openList('highlights')}>Highlights</button>
                <button type="button" onClick={() => libraryNav.openList('resources')}>Resources</button>
              </footer>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
