/**
 * The foot of a page (canvas page 16): its topics, what it links to, who can read it, and when it was
 * saved. What people rarely need is behind Details.
 */
import { useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon, { type IconName } from '@/components/react/Icon';
import { prototypeNoteRouteTo } from '@/lib/prototype-path';
import { useIsOffline } from '@/hooks/useIsOffline';
import { dedupeNoteTagsByName } from '@/utils/dedupe-note-tags';
import { PROTOTYPE_NOTE_LIST_NAV_SEARCH } from '@/utils/prototype-sidebar-highlight-active';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import type { LinkedNoteRef, NoteDetail } from '../../hooks/queries/useNote';
import { toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import PrototypeFolderTagEditor from '../prototype/PrototypeFolderTagEditor';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import PageNotebooks from './PageNotebooks';
import { openPageHistory } from './page-tools';
import { KEPT_HERE, savedWhen, whoCanRead, writtenOn } from './page-foot';

function Row({ icon, title, line, onClick }: { icon: IconName; title: string; line: string; onClick: () => void }) {
  return (
    <button type="button" className="h4-foot-row" onClick={onClick}>
      <span className="h4-foot-row__tile" aria-hidden>
        <Icon name={icon} size={15} />
      </span>
      <span className="h4-foot-row__words">
        <strong>{title}</strong>
        <span>{line}</span>
      </span>
      <Icon name="caret-right" size={11} aria-hidden />
    </button>
  );
}

const titleOf = (note: LinkedNoteRef) =>
  (note.noteType === 'resource' ? note.resourceTitle?.trim() : '') ||
  stripServerAutoUntitledNoteTitleForDisplay((note.title ?? '').trim()) ||
  'New note';

export default function PageFoot({
  note, isDraft, isOwn, authorName, contextSpaceId, spaceId, onDetails, destination,
}: {
  note: NoteDetail;
  isDraft: boolean;
  isOwn: boolean;
  authorName: string | null;
  contextSpaceId: string | null;
  /** Where the page is open, which is what its cover goes by. */
  spaceId: string | null;
  onDetails: () => void;
  /** Choosing who can read it, when that belongs here and not above the title. */
  destination: {
    label: string | null;
    isHome: boolean;
    anchorRef: RefObject<HTMLDivElement | null>;
    sheet: ReactNode;
    onOpen?: () => void;
  } | null;
}) {
  const navigate = useNavigate();
  const offline = useIsOffline();
  const [editing, setEditing] = useState(false);
  const who =
    isDraft && destination && !destination.isHome
      ? { shared: true, title: destination.label ?? '', line: 'They can read it once it is saved' }
      : whoCanRead(note, isOwn || isDraft, authorName);
  const whoRow = (
    <div className="h4-foot-who" ref={destination?.anchorRef}>
      <Row
        icon={who.shared ? 'user-group' : 'lock'}
        title={who.title}
        line={!who.shared && destination?.onOpen ? 'Choose a group to share it with' : who.line}
        onClick={destination?.onOpen ?? onDetails}
      />
      {destination?.sheet}
    </div>
  );
  if (isDraft) {
    return (
      <footer className="h4-page-foot">
        {whoRow}
        <Row icon="list-check" title="Start from a template" line="Pages with headings to fill in" onClick={onDetails} />
      </footer>
    );
  }
  const tags = dedupeNoteTagsByName(note.tags ?? []);
  const open = (id: string) =>
    void navigate({
      to: prototypeNoteRouteTo(),
      params: { noteId: noteParamSlug(id) },
      search: { ...PROTOTYPE_NOTE_LIST_NAV_SEARCH, space: toPrototypeSpaceSearchParam(contextSpaceId) },
    } as never);
  return (
    <footer className="h4-page-foot">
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
      {(note.linkedToNotes ?? []).map((linked) => (
        <Row key={`to-${linked.id}`} icon="file-lines" title={titleOf(linked)} line="Linked from this page" onClick={() => open(linked.id)} />
      ))}
      {(note.linkedFromNotes ?? []).map((linked) => (
        <Row key={`from-${linked.id}`} icon="file-lines" title={titleOf(linked)} line="Links to this page" onClick={() => open(linked.id)} />
      ))}
      {whoRow}
      {isOwn ? (
        <Row
          icon="clock-rotate-left"
          title={offline ? KEPT_HERE : savedWhen(note.updatedAt ?? note.createdAt, new Date())}
          line={writtenOn(note.createdAt, new Date())}
          onClick={() => openPageHistory(onDetails)}
        />
      ) : null}
      <Row icon="circle-info" title="Details" line={isOwn ? 'Links, templates and folders' : 'When it was written, and what people added'} onClick={onDetails} />
    </footer>
  );
}
