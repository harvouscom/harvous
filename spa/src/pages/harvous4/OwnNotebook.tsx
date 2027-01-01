/** A notebook that is only yours: a folder, a named Thread, or the year's, which holds every note you wrote in it. */
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useOwnFolders } from '../../hooks/queries/useOwnFolders';
import { usePrototypeStudyThread } from '../../hooks/queries/usePrototypeStudyThread';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { useLibraryPanelNav } from '../prototype/library-panel/use-library-panel-nav';
import { protoRelativeCaptionAbbrev } from '../prototype/proto-time';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { useServiceNote } from '../prototype/use-service-note';
import OpenNotebook, { PageList } from './OpenNotebook';
import { inOrder, pageTitle, rememberOpenedFrom } from './open-notebook';
import { coverFor, folderId, glyphFor } from './shelf';

const LISTED = 12;

export default function OwnNotebook({ id }: { id: string }) {
  const isYear = id === 'year';
  const navigate = useNavigate();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { beginPrototypeComposeSession } = useProtoShell();
  const libraryNav = useLibraryPanelNav();
  const { openNote } = useServiceNote(homeSpaceId);
  const notes = useHomeNotes();
  const isFolder = id.startsWith('folder_');
  const folders = useOwnFolders();
  const folder = isFolder ? folders.data?.find((one) => folderId(one.name) === id) : undefined;
  const clusters = usePrototypeStudyThreads(isYear || isFolder ? undefined : homeSpaceId ?? undefined);
  const thread = usePrototypeStudyThread(isYear || isFolder ? undefined : id, homeSpaceId);

  const year = new Date().getFullYear();
  const title = isYear
    ? String(year)
    : isFolder
      ? folder?.name ?? 'Notebook'
      : clusters.data?.find((cluster) => cluster.id === id)?.title?.trim() || thread.data?.threadTitle || 'Notebook';
  const all = isYear
    ? notes.notes
        .filter((note) => !note.createdAt || new Date(note.createdAt).getFullYear() === year)
        .map((note) => ({ id: note.id, title: pageTitle(note), at: note.updatedAt ?? note.createdAt ?? null }))
    : isFolder
      ? (folder?.pages ?? []).map((page) => ({ id: page.id, title: pageTitle(page), at: page.updatedAt }))
      : inOrder(thread.data?.nodes ?? [], thread.data?.memberOrder).map((node) => ({
        id: node.id, title: pageTitle(node), at: node.updatedAt,
      }));
  const loading = isYear ? !notes.ready : isFolder ? folders.isPending : thread.isPending;
  const failed = isFolder ? folders.isError : thread.isError;
  const latest = [...all].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0];
  const hasMore = all.length > LISTED || (isYear && notes.hasMoreNotes);

  const openPage = (noteId: string) => {
    rememberOpenedFrom(id);
    openNote(noteId);
  };
  const openTools = () => (folder ? libraryNav.openFolder(folder.name) : libraryNav.openThread(id));
  const write = () => {
    rememberOpenedFrom(id);
    beginPrototypeComposeSession(
      folder ? { seed: { primaryCollection: folder.name, collectionUserOverride: true } } : undefined,
    );
    void navigate({ to: prototypeHomeRouteTo() });
  };

  return (
    <OpenNotebook
      title={title}
      cover={isYear ? 'ink' : coverFor(null, id)}
      glyph={isYear ? 'hourglass' : glyphFor(title, id)}
      people={<span className="h4-nb__who">Only you</span>}
      onHome={() => void navigate({ to: prototypeHomeRouteTo() })}
      more={isYear ? undefined : { label: 'Edit notebook', onOpen: openTools }}
      left={
        <>
          <h2 className="h4-leaf__passage">{latest ? latest.title : 'A clean first page'}</h2>
          <p className="h4-leaf__when">{latest ? 'Where you left off' : 'Nothing is written here yet'}</p>
          <div className="h4-leaf__do">
            {latest ? (
              <button type="button" className="h4-go" onClick={() => openPage(latest.id)}>
                Keep writing
              </button>
            ) : null}
            {isYear || folder ? (
              <button type="button" className={latest ? 'h4-pill' : 'h4-go'} onClick={write}>
                New page
              </button>
            ) : null}
          </div>
        </>
      }
      right={
        <PageList
          title="Pages"
          empty={loading ? 'Opening…' : failed ? 'These pages did not load. Try again in a moment.' : 'Your pages will be listed here.'}
          pages={all.slice(0, LISTED).map((page) => ({
            id: page.id, title: page.title, meta: protoRelativeCaptionAbbrev(page.at), onOpen: () => openPage(page.id),
          }))}
          onAll={hasMore ? () => (isYear ? libraryNav.openList('notes') : openTools()) : undefined}
        />
      }
    />
  );
}
