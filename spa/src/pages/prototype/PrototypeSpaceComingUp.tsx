/**
 * "Coming up" inside a church space — the room's next gathering, and one tap
 * into notes on it.
 *
 * Shows **one** gathering: the next one, or the one just past inside the same
 * four-day wall the church card uses, so Thursday still shows Wednesday while
 * someone writes up what they heard. Never a list — the congregant doctrine is
 * *one next gathering per context you joined, never a schedule of any context*
 * (docs/future/CHURCH_SPACE_PLANS_AND_SERVICE_TIMES.md §1), and this is the
 * per-space half of it.
 *
 * It used to be read-only, and staff-only with it: the only read available was
 * the staff plan endpoint, so a member of the room saw nothing. Now it asks a
 * membership-gated endpoint, which means the people who actually gather here
 * can see what the room is on — and write about it, the same one tap the This
 * Sunday card gives the church's own service.
 *
 * Planning still happens in the My Church hub. This is the room telling you
 * what it is studying and handing you a page, not a door into editing the plan.
 *
 * Renders nothing at all when the space has no plan — which is the common case,
 * and must stay silent rather than occupy a room that never gathers.
 */
import { lazy, Suspense, useCallback, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeNoteRouteTo } from '@/lib/prototype-path';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { useMarkStepOpened } from '../../hooks/useMarkStepOpened';
import { useSpaceComingUp } from '../../hooks/queries/useSpaceComingUp';
import {
  buildStarterContent,
  currentSermonFor,
  formatServiceTime,
  sermonEyebrow,
  starterFolderForSermon,
  starterNoteTitle,
  type ChurchSermon,
} from '../../lib/church-services';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { landAgain, readerRouteForReference } from '../../utils/reader-nav';
import { noteParamSlug } from './proto-route-slugs';
/* Leaders only, so off the first paint. */
const PrototypeGatheringAgendaSheet = lazy(() => import('./PrototypeGatheringAgendaSheet'));

export interface PrototypeSpaceComingUpProps {
  spaceId: string | null;
  /**
   * Kept for callers that already know there is nothing to ask about. The read
   * itself is membership-gated now, so a member no longer needs staff status to
   * be allowed to look — this is an optimisation, not a permission.
   */
  enabled?: boolean;
  /**
   * The viewer leads this group, so the card also offers the gathering's agenda. Leaders only —
   * the server refuses everyone else, and members never see the row.
   */
  canLead?: boolean;
}

export default function PrototypeSpaceComingUp({ spaceId, enabled, canLead = false }: PrototypeSpaceComingUpProps) {
  const [agendaOpen, setAgendaOpen] = useState(false);
  const navigate = useNavigate();
  const { isMobileSidebar, closeDrawer, beginPrototypeComposeSession } = useProtoShell();
  const { data } = useSpaceComingUp(spaceId, { enabled });
  const markStepOpened = useMarkStepOpened();

  const openNote = useCallback(
    (noteId: string) => {
      navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(noteId) } });
      if (isMobileSidebar) closeDrawer({ preserveHistory: true });
    },
    [closeDrawer, isMobileSidebar, navigate],
  );

  /*
    Open the passage the room is on.

    The card knew the reference all along and did nothing with it: the only verb
    here was "write about this", which is the half of a study group's week that
    happens *at* the gathering. Reading the text beforehand is the other half,
    and it had no affordance anywhere in the room.

    `landAgain` because the reader's landing — the focus that singles the verse
    range out of the chapter — is dismissible by a stray tap, and the router
    treats an identical URL as no navigation at all. Without it, tapping this a
    second time after glancing away does nothing, which reads as a broken link.
  */
  const readPassage = useCallback(
    (reference: string) => {
      // No `t`: the reader opens in My Bible. See `readerRouteForReference`.
      const route = readerRouteForReference(reference);
      if (!route) return;
      navigate(landAgain(route));
      if (isMobileSidebar) closeDrawer({ preserveHistory: true });
    },
    [closeDrawer, isMobileSidebar, navigate],
  );

  const takeNotes = useCallback(
    (gathering: ChurchSermon) => {
      // Already wrote something for this gathering — open it rather than making
      // a second one. The server resolved this from the viewer's own note row.
      if (gathering.viewerNoteId) {
        openNote(gathering.viewerNoteId);
        return;
      }
      if (!spaceId) return;

      /*
        Written into the room, not into My Home — unlike the church's Sunday
        sermon, this gathering belongs to a space the viewer is a member of, so
        the note about it belongs beside the room's other notes.
      */
      const folder = starterFolderForSermon(gathering);

      // Editor first, create behind it — same reasoning as PrototypeHomeThisSunday, which this
      // has always mirrored line for line.
      beginPrototypeComposeSession({
        targetSpaceId: spaceId,
        seed: {
          title: starterNoteTitle(gathering),
          contentHtml: buildStarterContent(gathering, getEffectiveDefaultTranslation()),
          startedFromServiceId: gathering.id,
          startedFromServiceTitle: gathering.title,
          ...(folder
            ? {
                primaryCollection: folder,
                // Whoever planned the series named this grouping — chosen, not
                // guessed, which is also what stops the auto-folder pass
                // overwriting it.
                collectionUserOverride: true,
              }
            : {}),
          ...(gathering.starter
            ? {
                startedFromTemplateId: gathering.starter.templateId,
                startedFromTemplateName: gathering.starter.templateName,
              }
            : {}),
        },
      });
      // The old path reached this through openNote, which closed the drawer on the way.
      if (isMobileSidebar) closeDrawer({ preserveHistory: true });
      navigate({ to: prototypeHomeRouteTo() });
    },
    [beginPrototypeComposeSession, closeDrawer, isMobileSidebar, navigate, openNote, spaceId],
  );

  /*
    Undated rows are dropped first: the staff plan carries a backlog of ideas,
    and "coming up" must never be answered with something nobody has committed
    to a day. Channels never reach here — the server returns no services for
    them, because a channel's entries are unpublished staff intentions rather
    than a time anyone turns up for.
  */
  const gathering = data?.services
    ? currentSermonFor(
        data.services.filter(
          (service): service is typeof service & { serviceDate: string } =>
            service.serviceDate !== null,
        ),
      )
    : null;
  if (!gathering) return null;

  /*
    When it meets, as one subordinate phrase.

    `sermonEyebrow` already names the day in the reader's own terms ("This
    Tuesday", "Today", "Last Wednesday"), so the room's declared weekday would
    only repeat it — "This Tuesday · Tuesdays · 7:00pm" says Tuesday twice. The
    hour is the part the day cannot carry, so that is the part that joins it.
  */
  const whenLabel = data?.space?.meetingTime
    ? `${sermonEyebrow(gathering)} · ${formatServiceTime(data.space.meetingTime)}`
    : sermonEyebrow(gathering);
  const hasNote = Boolean(gathering.viewerNoteId);
  /* This week is a lesson of the room's study plan, so the card opens it, and writing about it
     becomes the row below. */
  const lesson = gathering.lesson ?? null;
  /*
    Only when the reference actually resolves to a chapter. A gathering can be
    planned with no passage yet ("No passage yet" below), and a plan can carry a
    reference the parser does not recognise — offering to open either would be a
    row that lands nowhere.
  */
  const readableReference =
    gathering.reference &&
    readerRouteForReference(gathering.reference)
      ? gathering.reference
      : null;

  return (
    <div className="proto-home-section">
      {/*
        The run, not the date.

        This eyebrow used to be "This Tuesday · Tuesdays · 7:00pm" — the room's
        appointment, with what it was studying underneath. A room's subject is
        what it is studying; when it meets is an attribute of that, so the study
        leads and the day follows it into the row's own meta line. The series is
        the truest name for the run when there is one; without one there is
        nothing to name but the section.
      */}
      <p className="proto-caption proto-home-section__eyebrow">
        {/* A lesson's run is the room's current Thread, already named by the card above. */}
        {(!lesson && gathering.seriesTitle) || 'Coming up'}
      </p>
      <div className="proto-glass-surface proto-glass-surface--panel proto-church-tools proto-home-cascade">
        <button
          type="button"
          className="proto-church-tools__row"
          aria-label={
            lesson
              ? `Open the lesson ${gathering.title}`
              : hasNote
                ? 'Open my note on this study'
                : 'New note on this study'
          }
          onClick={() => {
            if (!lesson) return takeNotes(gathering);
            markStepOpened(lesson.threadId, lesson.noteId);
            openNote(lesson.noteId);
          }}
        >
          <span className="proto-church-tools__row-icon" aria-hidden>
            <Icon name="calendar-check" size={13} />
          </span>
          <span className="proto-church-tools__row-text">
            <span
              className="pds-list-title proto-church-tools__row-title proto-marquee"
              title={gathering.title}
            >
              <span>{gathering.title}</span>
            </span>
            {/* Passage, then day. The series has moved up to the eyebrow, so
                repeating it here would say the same thing twice in one card. */}
            <span className="proto-caption proto-church-tools__row-meta proto-marquee-self">
              {/* A lesson's passage has its own row below, and a phone has no room for both. */}
              {lesson && readableReference
                ? whenLabel
                : `${gathering.reference || 'No passage yet'} · ${whenLabel}`}
            </span>
          </span>
          <span className="proto-church-tools__row-chevron" aria-hidden>
            <Icon name={lesson || hasNote ? 'caret-right' : 'pen-to-square'} size={11} />
          </span>
        </button>
        {lesson ? (
          <button type="button" className="proto-church-tools__row" onClick={() => takeNotes(gathering)}>
            <span className="proto-church-tools__row-icon" aria-hidden>
              <Icon name="pen-to-square" size={13} />
            </span>
            <span className="proto-church-tools__row-text">
              <span className="pds-list-title proto-church-tools__row-title">
                {hasNote ? 'Your notes' : 'Take notes'}
              </span>
            </span>
            <span className="proto-church-tools__row-chevron" aria-hidden>
              <Icon name="caret-right" size={11} />
            </span>
          </button>
        ) : null}
        {/*
          A second row in the same card, not a control tucked into the first.
          `proto-church-tools` is the row-list card, so this is the shape it
          already has — and the alternative, making the reference inside the
          first row tappable, would have nested one button inside another.

          Order says the week: the gathering is what this card is *about*, so it
          keeps the top; reading is what you do between now and then.

          The row is named by the passage rather than by "Read the passage" —
          the plain name of where you would land, the same trade the companion
          row makes. The verb is carried by the glyph and the label.
        */}
        {readableReference ? (
          <button
            type="button"
            className="proto-church-tools__row"
            aria-label={`Read ${readableReference}`}
            onClick={() => readPassage(readableReference)}
          >
            <span className="proto-church-tools__row-icon" aria-hidden>
              <Icon name="book-open" size={13} />
            </span>
            <span className="proto-church-tools__row-text">
              <span
                className="pds-list-title proto-church-tools__row-title proto-marquee"
                title={readableReference}
              >
                <span>{readableReference}</span>
              </span>
              <span className="proto-caption proto-church-tools__row-meta proto-marquee-self">
                Read it
              </span>
            </span>
            <span className="proto-church-tools__row-chevron" aria-hidden>
              <Icon name="caret-right" size={11} />
            </span>
          </button>
        ) : null}
        {/* Leaders only: the run of the evening. A third row in the same card rather than a
            control inside the first — same reasoning as the passage row above. */}
        {canLead && spaceId ? (
          <button
            type="button"
            className="proto-church-tools__row"
            aria-label={`Agenda for ${gathering.title}`}
            onClick={() => setAgendaOpen(true)}
          >
            <span className="proto-church-tools__row-icon" aria-hidden>
              <Icon name="list-ol" size={13} />
            </span>
            <span className="proto-church-tools__row-text">
              <span className="pds-list-title proto-church-tools__row-title">Agenda</span>
              <span className="proto-caption proto-church-tools__row-meta">For leaders</span>
            </span>
            <span className="proto-church-tools__row-chevron" aria-hidden>
              <Icon name="caret-right" size={11} />
            </span>
          </button>
        ) : null}
      </div>
      {canLead && spaceId && agendaOpen ? (
        <Suspense fallback={null}>
          <PrototypeGatheringAgendaSheet
            open={agendaOpen}
            spaceId={spaceId}
            gathering={{ id: gathering.id, title: gathering.title }}
            onOpenChange={setAgendaOpen}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
