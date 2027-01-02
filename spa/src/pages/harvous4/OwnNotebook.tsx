/** A notebook that is only yours: a folder, a named Thread, or the year's, which holds every note you wrote in it. */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useNote } from '../../hooks/queries/useNote';
import { useOwnFolders } from '../../hooks/queries/useOwnFolders';
import { usePrototypeStudyThread } from '../../hooks/queries/usePrototypeStudyThread';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { useLibraryPanelNav } from '../prototype/library-panel/use-library-panel-nav';
import { protoRelativeCaptionAbbrev } from '../prototype/proto-time';
import { useHomeNotes } from '../prototype/useHomeNotes';
import { useServiceNote } from '../prototype/use-service-note';
import Blank from './Blank';
import OpenNotebook, { PageList, PageWords } from './OpenNotebook';
import { inOrder, pageLines, pageTitle, rememberOpenedFrom } from './open-notebook';
import NotebookMenu from './NotebookMenu';
import { coverFor, folderId, glyphFor } from './shelf';
import { shown, starterOf, type StarterPage } from './starters';
import { starterPageHtml } from './use-start-notebook';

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
  const starter = folder ? starterOf(folder.name, folder.pages) : undefined;
  const [menu, setMenu] = useState(false);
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
  const hasMore = (all.length > LISTED && !starter?.pages.length) || (isYear && notes.hasMoreNotes);

  const openPage = (noteId: string) => {
    rememberOpenedFrom(id);
    openNote(noteId);
  };
  const openTools = () => (folder ? libraryNav.openFolder(folder.name) : libraryNav.openThread(id));
  const write = (page?: StarterPage) => {
    rememberOpenedFrom(id);
    const ready = page
      ? { title: page.title, contentHtml: starterPageHtml(page), startedFromTemplateId: page.id }
      : starter?.sheet
        ? { contentHtml: starter.sheet.html, startedFromTemplateId: `starter_${starter.id}_page` }
        : null;
    beginPrototypeComposeSession(
      folder
        ? {
            seed: {
              primaryCollection: folder.name, collectionUserOverride: true,
              ...(ready && starter ? { ...ready, startedFromTemplateName: starter.title } : {}),
            },
          }
        : undefined,
    );
    void navigate({ to: prototypeHomeRouteTo() });
  };
  /* A ready notebook keeps its own order, with the pages you have not opened still waiting in it. */
  const startedBy = new Map((folder?.pages ?? []).map((page) => [page.startedFrom, page.id]));
  const waiting = (starter?.pages ?? []).filter((page) => !startedBy.has(page.id));
  const planned = new Set((starter?.pages ?? []).map((page) => startedBy.get(page.id)));
  const nextUp = waiting[0];
  const last = useNote(nextUp ? '' : latest?.id ?? '').data;
  const cover = isYear ? 'ink' : starter?.cover ?? coverFor(null, id);
  const glyph = isYear ? 'hourglass' : starter?.glyph ?? glyphFor(title, id);
  const canAdd = isYear || Boolean(folder);
  const row = (page: (typeof all)[number]) => ({
    id: page.id, title: page.title, meta: protoRelativeCaptionAbbrev(page.at), onOpen: () => openPage(page.id),
  });
  const listed = starter?.pages.length
    ? [
        ...starter.pages.map((page, i) => {
          const written = all.find((one) => one.id === startedBy.get(page.id));
          return written ? row(written) : { id: page.id, title: page.title, meta: shown(page.passage), waiting: i + 1, onOpen: () => write(page) };
        }),
        ...all.filter((page) => !planned.has(page.id)).map(row),
      ]
    : all.slice(0, LISTED).map(row);

  return (
    <>
    <OpenNotebook
      title={title}
      cover={cover}
      glyph={glyph}
      people={<span className="h4-nb__who">Only you</span>}
      onHome={() => void navigate({ to: prototypeHomeRouteTo() })}
      more={isYear ? undefined : { label: 'Edit notebook', onOpen: () => setMenu(true) }}
      left={
        nextUp ? (
          <>
            <h2 className="h4-leaf__passage">{nextUp.title}</h2>
            <p className="h4-leaf__when">{shown(nextUp.passage)}</p>
            <p className="h4-leaf__ask">{nextUp.ask}</p>
            <div className="h4-leaf__do"><button type="button" className="h4-go" onClick={() => write(nextUp)}>Start this page</button></div>
          </>
        ) : latest ? (
          <>
            <h2 className="h4-leaf__passage">{latest.title}</h2>
            <p className="h4-leaf__when">Where you left off</p>
            <PageWords lines={pageLines(last?.content, latest.title)} label={`Open ${latest.title}`} onOpen={() => openPage(latest.id)} />
            <div className="h4-leaf__do"><button type="button" className="h4-go" onClick={() => openPage(latest.id)}>Keep writing</button></div>
          </>
        ) : loading ? (
          <div className="h4-wait" role="status" aria-label="Opening"><span /><span /><span /></div>
        ) : failed ? null : (
          <Blank cover={cover} glyph={glyph} title="A clean first page" line="Write anything here. Only you can read it.">
            {canAdd ? <button type="button" className="h4-go" onClick={() => write()}>Start writing</button> : null}
          </Blank>
        )
      }
      right={
        <PageList
          title="Pages"
          empty="Each page you write lines up here."
          wait={loading ? 'Opening…' : failed ? 'These pages did not load. Try again in a moment.' : undefined}
          onNew={canAdd ? () => write() : undefined}
          pages={listed}
          onAll={hasMore ? () => (isYear ? libraryNav.openList('notes') : openTools()) : undefined}
        />
      }
    />
    {menu && !isYear ? (
      <NotebookMenu id={id} name={title} named={Boolean(folder)} pages={all.length} onPages={openTools} onClose={() => setMenu(false)} />
    ) : null}
    </>
  );
}
