/**
 * What a page is: who can read it, which notebooks and topics it is in, and when it was saved. It opens
 * from the cover, so the page itself holds only writing (Derek, 2027-01-01: after the content these
 * "feel randomly placed").
 */
import { useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon, { type IconName } from '@/components/react/Icon';
import { prototypeNoteRouteTo } from '@/lib/prototype-path';
import { useIsOffline } from '@/hooks/useIsOffline';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { dedupeNoteTagsByName } from '@/utils/dedupe-note-tags';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import type { LinkedNoteRef, NoteDetail } from '../../hooks/queries/useNote';
import { toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import PrototypeFolderTagEditor from '../prototype/PrototypeFolderTagEditor';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import PageNotebooks from './PageNotebooks';
import { openPageHistory } from './page-tools';
import { KEPT_HERE, savedWhen, whoReads, writtenOn } from './page-foot';

function Row({ icon, title, line, onClick, isOpen }: {
  icon: IconName; title: string; line: string; onClick?: () => void; isOpen?: boolean;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="h4-foot-row" {...(onClick ? { type: 'button' as const, onClick, 'aria-expanded': isOpen } : {})}>
      <span className="h4-foot-row__tile" aria-hidden>
        <Icon name={icon} size={15} />
      </span>
      <span className="h4-foot-row__words">
        <strong>{title}</strong>
        <span>{line}</span>
      </span>
      {onClick ? <Icon name={isOpen ? 'caret-down' : 'caret-right'} size={11} aria-hidden /> : null}
    </Tag>
  );
}

/** Choosing who can read it, when that belongs here and not above the title. */
export type Destination = {
  label: string | null;
  isHome: boolean;
  anchorRef: RefObject<HTMLDivElement | null>;
  sheet: ReactNode;
  isOpen: boolean;
  onOpen?: () => void;
};

const titleOf = (note: LinkedNoteRef) =>
  (note.noteType === 'resource' ? note.resourceTitle?.trim() : '') ||
  stripServerAutoUntitledNoteTitleForDisplay((note.title ?? '').trim()) ||
  'New note';

export default function PageAbout({
  note, isDraft, isOwn, authorName, contextSpaceId, spaceId, html, onClose, destination,
}: {
  note: NoteDetail;
  isDraft: boolean;
  isOwn: boolean;
  authorName: string | null;
  contextSpaceId: string | null;
  /** Where the page is open, which is what its cover goes by. */
  spaceId: string | null;
  /** What is on the page now, saved or not. */
  html: string;
  onClose: () => void;
  destination: Destination | null;
}) {
  const navigate = useNavigate();
  const offline = useIsOffline();
  const [editing, setEditing] = useState(false);
  const who = whoReads(note, isDraft, isOwn, authorName, destination);
  const whoRow = (
    <div className="h4-foot-who" ref={destination?.anchorRef}>
      <Row
        icon={who.shared ? 'user-group' : 'lock'}
        title={who.title}
        line={!who.shared && destination?.onOpen ? 'Choose a group to share it with' : who.line}
        onClick={destination?.onOpen}
        isOpen={destination?.onOpen ? destination.isOpen : undefined}
      />
      {destination?.sheet}
    </div>
  );
  if (isDraft) return <section className="h4-details__about">{whoRow}</section>;
  const words = stripHtmlForListPreview(html, Infinity).split(/\s+/).filter(Boolean).length;
  const tags = dedupeNoteTagsByName(note.tags ?? []);
  const open = (id: string) => {
    onClose();
    void navigate({
      to: prototypeNoteRouteTo(),
      params: { noteId: noteParamSlug(id) },
      search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH, space: toPrototypeSpaceSearchParam(contextSpaceId) },
    } as never);
  };
  return (
    <section className="h4-details__about">
      {whoRow}
      {isOwn ? (
        <>
          <PageNotebooks note={note} spaceId={spaceId} />
          <div className="h4-topics">
            {editing
              ? null
              : tags.map((tag) => (
                  <span key={tag.id}>
                    <Icon name="tag" size={10} aria-hidden />
                    {tag.name}
                  </span>
                ))}
            <button type="button" className="h4-topics__add" aria-expanded={editing} onClick={() => setEditing(!editing)}>
              {editing ? 'Done' : tags.length ? 'Edit' : 'Add a topic'}
            </button>
          </div>
          {editing ? (
            <div className="h4-topics__edit">
              <PrototypeFolderTagEditor note={note} contextSpaceId={contextSpaceId} tagsOnly />
            </div>
          ) : null}
        </>
      ) : null}
      {isOwn ? (
        <Row
          icon="clock-rotate-left"
          title={offline ? KEPT_HERE : savedWhen(note.updatedAt ?? note.createdAt, new Date())}
          line={`${writtenOn(note.createdAt, new Date())}${words ? `, ${words === 1 ? '1 word' : `${words} words`}` : ''}`}
          onClick={() => {
            onClose();
            openPageHistory();
          }}
        />
      ) : null}
      {/* Your own page's links have their own place below, where you can add to them. */}
      {isOwn ? null : (
        <>
          {(note.linkedToNotes ?? []).map((linked) => (
            <Row key={`to-${linked.id}`} icon="file-lines" title={titleOf(linked)} line="Linked from this page" onClick={() => open(linked.id)} />
          ))}
          {(note.linkedFromNotes ?? []).map((linked) => (
            <Row key={`from-${linked.id}`} icon="file-lines" title={titleOf(linked)} line="Links to this page" onClick={() => open(linked.id)} />
          ))}
        </>
      )}
    </section>
  );
}
