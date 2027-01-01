/**
 * A notebook you share: a group's, a family's or a ministry's. It opens at the next time you meet,
 * with what has been written on the facing page.
 *
 * The rest of what a space can do (planner, library, templates, study plans) is still in today's
 * screen, behind the three dots.
 */
import { useMemo, useState } from 'react';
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
import { toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import { useLibraryPanelNav } from '../prototype/library-panel/use-library-panel-nav';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { protoRelativeCaptionAbbrev } from '../prototype/proto-time';
import PrototypeSpaceHub from '../prototype/PrototypeSpaceHub';
import SharedSpaceMemberAvatar from '../prototype/SharedSpaceMemberAvatar';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { useServiceNote } from '../prototype/use-service-note';
import OpenNotebook, { PageList } from './OpenNotebook';
import { Screen, TopBar } from './Screen';
import { meetLine, openAt, pageTitle, passageStart, stopsFor } from './open-notebook';
import { coverFor, glyphFor } from './shelf';

const LISTED = 6;
const FACES = 4;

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
  const verse = start ? chapter.data?.verses.find((v) => v.number === start.verse)?.text : null;

  const title = spaceTitle ?? 'Notebook';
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

  return (
    <OpenNotebook
      title={title}
      cover={coverFor(space?.color, activeSpaceId ?? '')}
      glyph={space?.orgId ? 'church' : glyphFor(title, activeSpaceId ?? '')}
      onHome={goHome}
      more={{ label: 'People and tools', onOpen: () => setTools(true) }}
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
              {verse ? <p className="h4-leaf__verse">{verse}</p> : null}
            </>
          ) : coming.isPending ? null : (
            <>
              <h2 className="h4-leaf__passage">{thread?.title ?? 'Write whenever'}</h2>
              <p className="h4-leaf__when">{(thread && sequenceStepLabel(thread)) ?? 'No day is set for meeting'}</p>
            </>
          )}
          <div className="h4-leaf__do">
            {gathering ? (
              <button type="button" className="h4-go" onClick={() => takeNotes(gathering)}>
                {gathering.viewerNoteId ? 'Open your note' : 'Write a note'}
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
        <PageList
          title="Pages"
          empty={notes.ready ? 'Nothing is written here yet.' : 'Opening…'}
          pages={notes.notes.slice(0, LISTED).map((note) => {
            const { name, member } = who(note);
            return {
              id: note.id,
              title: pageTitle(note),
              meta: [name, protoRelativeCaptionAbbrev(note.updatedAt ?? note.createdAt)].filter(Boolean).join(', '),
              face: (
                <SharedSpaceMemberAvatar
                  userId={note.authorUserId ?? member?.userId ?? ''}
                  displayName={name}
                  firstName={member?.firstName}
                  profileImageUrl={member?.profileImageUrl}
                  userColor={note.authorColor ?? member?.userColor}
                  className="h4-face h4-face--line"
                />
              ),
              onOpen: () => openPage(note.id),
            };
          })}
          onAll={
            notes.notes.length > LISTED || notes.hasMoreNotes ? () => libraryNav.openList('notes') : undefined
          }
        />
      }
    />
  );
}
