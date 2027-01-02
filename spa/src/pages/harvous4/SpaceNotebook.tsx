/**
 * A notebook you share: a group's, a family's or a ministry's. It opens at the next time you meet,
 * with what has been written on the facing page.
 *
 * The rest of what a space can do (planner, library, templates, study plans) is still in today's
 * screen, behind the three dots.
 */
import { useMemo, useState } from 'react';
import { useUser } from '@clerk/clerk-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug } from '@/utils/bible-book-chapters';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { useActiveSpace } from '../../hooks/useActiveSpace';
import { useLocalDay } from '../../hooks/useLocalDay';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { usePrototypeBibleChapter } from '../../hooks/queries/usePrototypeBibleChapter';
import { useSpaceMembers, type SpaceNoteRow } from '../../hooks/queries/useSpace';
import { useSpaceComingUp } from '../../hooks/queries/useSpaceComingUp';
import { selectCurrentSpaceThread, sequenceStepLabel, useSpaceGroupThreads } from '../../hooks/queries/useSpaceGroupThreads';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { canComposeInSpace } from '../../lib/shared-space-capabilities';
import { normalizePrototypeApiSpaceId, toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import { useLibraryPanelNav } from '../prototype/library-panel/use-library-panel-nav';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { protoRelativeCaptionAbbrev } from '../prototype/proto-time';
import PrototypeSpaceHub from '../prototype/PrototypeSpaceHub';
import SharedSpaceMemberAvatar from '../prototype/SharedSpaceMemberAvatar';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { useServiceNote } from '../prototype/use-service-note';
import Blank from './Blank';
import { readPassage } from './facing';
import OpenNotebook, { PageList } from './OpenNotebook';
import GroupMenu from './GroupMenu';
import { useFamilySpaceId } from './FamilyShelf';
import { Screen, TopBar } from './Screen';
import { meetLine, openAt, pageTitle, passageStart, stopsFor } from './open-notebook';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { useCreateSimpleNote } from '../../hooks/mutations/useCreateSimpleNote';
import { toastError } from '../../lib/error-copy';
import { spaceNotesQueryKey } from '../../lib/space-notes-cache';
import { buildVotdScripturePillHtml } from '../../lib/votd-scripture-pill-html';
import ThumbBar, { useKeptDraft } from './ThumbBar';
import { typedHtml } from './FirstLine';
import { namesLine, pagesForGathering } from './gathering-pages';
import { coverFor, glyphFor } from './shelf';

const LISTED = 6;
const FACES = 4;

type Member = NonNullable<ReturnType<typeof useSpaceMembers>['data']>['members'][number];
type Who = { name: string; member?: Member };
function Face({ note, who: { name, member }, line = false }: { note: SpaceNoteRow; who: Who; line?: boolean }) {
  return (
    <SharedSpaceMemberAvatar
      userId={note.authorUserId ?? member?.userId ?? ''}
      displayName={name}
      firstName={member?.firstName}
      profileImageUrl={member?.profileImageUrl}
      userColor={note.authorColor ?? member?.userColor}
      className={`h4-face${line ? ' h4-face--line' : ''}`}
    />
  );
}

export default function SpaceNotebook() {
  const navigate = useNavigate();
  const { activeSpaceId, spaceTitle, space } = useActiveSpace();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { beginPrototypeComposeSession } = useProtoShell();
  const switchToSpace = useSwitchToSpace();
  const libraryNav = useLibraryPanelNav();
  const { takeNotes } = useServiceNote(homeSpaceId);
  const roster = useSpaceMembers(activeSpaceId ?? '').data;
  const coming = useSpaceComingUp(activeSpaceId);
  const threads = useSpaceGroupThreads(activeSpaceId ?? undefined).data;
  const notes = useHomeNotes(activeSpaceId);
  const [tools, setTools] = useState(false);
  const [menu, setMenu] = useState(false);
  const familySpace = useFamilySpaceId();
  const [picked, setPicked] = useState<string | null>(null);
  const dayKey = useLocalDay();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [dayKey, coming.data]);

  const { stops, current } = useMemo(() => openAt(coming.data?.services ?? [], now), [coming.data, now]);
  const gathering = stops.find((stop) => stop.id === picked) ?? current;
  const thread = selectCurrentSpaceThread(threads ?? []);
  const labels = stopsFor(stops, thread?.lessons?.orderedNoteIds);

  const start = passageStart(gathering?.reference);
  const chapter = usePrototypeBibleChapter(start?.book, start?.chapter, getEffectiveDefaultTranslation());
  const range = readPassage(gathering?.reference);
  const verses = start
    ? (chapter.data?.verses ?? []).filter((v) => v.number >= start.verse && v.number <= Math.max(start.verse, range?.to ?? 0)).slice(0, 12)
    : [];

  /* Write first, then read each other. Anyone can still open theirs sooner. */
  const { isMobileSidebar } = useProtoShell();
  const [early, setEarly] = useState<string | null>(null);
  const [draft, setDraft] = useKeptDraft(`harvous-4-gathering-${gathering?.id ?? 'none'}`);
  const { mutate: keepPage, isPending: keeping } = useCreateSimpleNote();
  const queryClient = useQueryClient();
  const { user } = useUser();
  const thisTime = pagesForGathering(notes.notes, gathering, coming.data?.services ?? []);
  const mine = thisTime.find((note) => note.isOwnNote) ?? null;
  const theirs = thisTime.filter((note) => !note.isOwnNote);
  const written = Boolean(mine || gathering?.viewerNoteId);
  const covered = gathering !== null && theirs.length > 0 && !written && early !== gathering?.id;

  const title = spaceTitle ?? 'Notebook';
  const cover = coverFor(space?.color, activeSpaceId ?? '');
  const glyph = space?.orgId ? 'church' : glyphFor(title, activeSpaceId ?? '');
  const goHome = () => switchToSpace(null);

  if (tools) {
    return (
      <Screen>
        <TopBar onHome={goHome} />
        <button type="button" className="h4-pill h4-back" onClick={() => setTools(false)}>
          <Icon name="caret-left" size={11} aria-hidden /> Back to notebook
        </button>
        <div className="proto-hub-frame">
          <PrototypeSpaceHub />
        </div>
      </Screen>
    );
  }

  const members = roster?.members ?? [];
  const role = space?.role ?? (roster?.isOwner ? 'owner' : 'member');
  const canWrite = canComposeInSpace({ type: space?.type, orgId: space?.orgId, role });
  const who = (note: SpaceNoteRow) => {
    const member = members.find((m) => m.userId === note.authorUserId);
    return { name: note.isOwnNote ? 'You' : note.authorDisplayName ?? member?.displayName ?? 'Member', member };
  };

  const reading = covered ? [] : theirs;

  const openPage = (noteId: string) =>
    void navigate({
      to: prototypeNoteRouteTo(),
      params: { noteId: noteParamSlug(noteId) },
      search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH, space: toPrototypeSpaceSearchParam(activeSpaceId) },
    });
  const write = () => {
    if (!activeSpaceId) return;
    /* A ministry's followers would see its draft as it was typed, so that one starts at home. */
    beginPrototypeComposeSession(space?.orgId && space.type === 'public' ? undefined : { targetSpaceId: activeSpaceId });
    void navigate({ to: prototypeHomeRouteTo() });
  };

  const seedHtml = (gathering?.reference ? buildVotdScripturePillHtml(gathering.reference, getEffectiveDefaultTranslation()) : '') + typedHtml(draft);
  const keepDraft = () => {
    if (!gathering || !activeSpaceId || keeping || !draft.trim()) return;
    keepPage(
      {
        spaceId: activeSpaceId, title: '', content: seedHtml, startedFromServiceId: gathering.id,
        startedFromServiceTitle: gathering.title, allowOffline: false, canonicalHomeSpaceId: homeSpaceId,
      },
      {
        onSuccess: () => {
          setDraft('');
          void coming.refetch();
          void queryClient.invalidateQueries({ queryKey: spaceNotesQueryKey(activeSpaceId) });
        },
        onError: (error) => toastError(error, 'Could not keep that yet. Your words are still here.'),
      },
    );
  };
  const wholePage = () => {
    if (!gathering || !activeSpaceId) return;
    beginPrototypeComposeSession({
      targetSpaceId: activeSpaceId,
      seed: { contentHtml: `${seedHtml}<p></p>`, startedFromServiceId: gathering.id, startedFromServiceTitle: gathering.title },
    });
    setDraft('');
    void navigate({ to: prototypeHomeRouteTo() });
  };
  const thumb = isMobileSidebar && gathering !== null && canWrite && !(space?.orgId && space.type === 'public');
  const listed = covered ? notes.notes.filter((note) => !theirs.includes(note)) : notes.notes;

  return (
    <>
    <OpenNotebook
      title={title}
      cover={cover}
      glyph={glyph}
      onHome={goHome}
      more={{ label: 'Notebook', onOpen: () => setMenu(true) }}
      people={
        members.length > 1 ? (
          <button type="button" className="h4-faces" onClick={() => setTools(true)} aria-label={`${roster!.memberCount} people`}>
            {members.slice(0, FACES).map((member) => (
              <SharedSpaceMemberAvatar key={member.userId} {...member} className="h4-face" />
            ))}
            {roster!.memberCount > FACES ? <span className="h4-faces__rest">+{roster!.memberCount - FACES}</span> : null}
          </button>
        ) : null
      }
      left={
        <>
          {labels.length > 1 ? (
            <div className="h4-switch h4-weeks" role="group" aria-label="When you meet">
              {labels.map((stop, i) => (
                <button
                  key={stop.id}
                  type="button"
                  className="h4-switch__option"
                  aria-pressed={stop.id === gathering?.id}
                  aria-label={`${stop.label}, ${stops[i].reference ?? stops[i].title}`}
                  onClick={() => setPicked(stop.id)}
                >
                  {stop.id === gathering?.id ? stop.label : stop.short}
                </button>
              ))}
            </div>
          ) : null}
          {gathering ? (
            <>
              <h2 className="h4-leaf__passage">{gathering.reference ?? gathering.title}</h2>
              <p className="h4-leaf__when">{meetLine(gathering, now)}</p>
              {verses.length ? (
                <p className="h4-leaf__verse h4-words">{verses.map((v) => <span key={v.number}>{v.text.trim()} </span>)}</p>
              ) : null}
            </>
          ) : coming.isPending ? null : thread ? (
            <>
              <h2 className="h4-leaf__passage">{thread.title}</h2>
              <p className="h4-leaf__when">{sequenceStepLabel(thread) ?? 'No day is set for meeting'}</p>
            </>
          ) : (
            <Blank
              cover={cover} glyph={glyph} title="Write whenever"
              line={canWrite ? 'No day is set for meeting. What you write here, everyone in it can read.' : 'No day is set for meeting. New pages show up here.'}
            />
          )}
          <div className="h4-leaf__do">
            {thumb ? null : gathering ? (
              <button type="button" className="h4-go" onClick={() => (mine ? openPage(mine.id) : takeNotes(gathering))}>
                {written ? 'Open your note' : 'Write a note'}
              </button>
            ) : canWrite ? (
              <button type="button" className="h4-go" onClick={write}>
                Write a note
              </button>
            ) : null}
            {start ? (
              <button
                type="button"
                className="h4-pill"
                onClick={() =>
                  void navigate({
                    to: prototypeReadRouteTo(),
                    params: { book: bookSlug(start.book), chapter: String(start.chapter) },
                  })
                }
              >
                Read
              </button>
            ) : null}
          </div>
        </>
      }
      right={
        <>
          {covered ? (
            <section className="h4-covered">
              <div className="h4-closed" aria-hidden>
                {theirs.slice(0, 3).map((note) => <span key={note.id}><Face note={note} who={who(note)} /><i /><i /><i /></span>)}
              </div>
              <h2>{namesLine(theirs.map((note) => who(note).name))}</h2>
              <p>Write yours first, and theirs open here.</p>
              <button type="button" className="h4-pill" onClick={() => setEarly(gathering!.id)}>Read now</button>
            </section>
          ) : null}
          {reading.map((note) => (
            <button key={note.id} type="button" className="h4-said" onClick={() => openPage(note.id)}>
              <span className="h4-said__who"><Face note={note} who={who(note)} /><strong>{who(note).name}</strong></span>
              <span className="h4-said__words">{stripHtmlForListPreview(note.content ?? '', 260) || pageTitle(note)}</span>
            </button>
          ))}
        <PageList
          title={covered || reading.length ? 'Earlier' : 'Pages'}
          empty={covered || reading.length ? 'Pages from other weeks line up here.' : 'What you each write lines up here.'}
          wait={notes.ready ? undefined : 'Opening…'}
          pages={listed.filter((note) => !reading.includes(note) && note !== mine).slice(0, LISTED).map((note) => {
            const { name, member } = who(note);
            return {
              id: note.id,
              title: pageTitle(note),
              meta: [name, protoRelativeCaptionAbbrev(note.updatedAt ?? note.createdAt)].filter(Boolean).join(', '),
              face: <Face note={note} who={{ name, member }} line />,
              onOpen: () => openPage(note.id),
            };
          })}
          onAll={
            notes.notes.length > LISTED || notes.hasMoreNotes ? () => libraryNav.openList('notes') : undefined
          }
          />
        </>
      }
    />
    {menu && activeSpaceId ? (
      <GroupMenu
        id={space?.id ?? activeSpaceId} title={title}
        people={members.filter((m) => m.userId !== user?.id).slice(0, 4).map((m) => m.displayName).join(', ')}
        /* The one who started it cannot leave, and a family is left from its settings. */
        canLeave={roster?.isOwner === false && normalizePrototypeApiSpaceId(activeSpaceId) !== normalizePrototypeApiSpaceId(familySpace ?? '')}
        onTools={() => { setMenu(false); setTools(true); }} onGone={goHome} onClose={() => setMenu(false)}
      />
    ) : null}
    {thumb ? (
      <ThumbBar
        ask="What did you notice?"
        face={<SharedSpaceMemberAvatar userId={user?.id ?? ''} displayName={user?.firstName ?? 'You'} firstName={user?.firstName} className="h4-face" />}
        audience="Your group can read this"
        text={draft} onText={setDraft} busy={keeping} onKeep={keepDraft} onWhole={wholePage}
        kept={written ? {
          text: mine ? pageTitle(mine) : 'Open your note',
          onOpen: () => (mine ? openPage(mine.id) : takeNotes(gathering!)),
        } : null}
      />
    ) : null}
    </>
  );
}
