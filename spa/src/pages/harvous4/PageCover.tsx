/** The cover a page lies on: the top edge of its notebook, which opens it. */
import { useEffect } from 'react';
import { toast } from '@/utils/toast';
import { useRemoveNoteFromThreadCluster } from '../../hooks/mutations/useRemoveNoteFromThreadCluster';
import type { NoteDetail } from '../../hooks/queries/useNote';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { toastError } from '../../lib/error-copy';
import { NotebookGlyph, paint } from './Notebook';
import { setPageRemoval, setPageToolsHost } from './page-tools';
import { putIn, takeOut } from './filing';
import { useFiling } from './use-filing';
import { useNotebooksOfPage, useOpenNotebook } from './use-notebooks-of-page';
import './harvous-4.css';

/** What the page's menu can take it out of. The year holds everything you wrote, so it never offers. */
function usePageRemovalFor(note: NoteDetail | null, notebook: ReturnType<typeof useNotebooksOfPage>) {
  const { cover, threads } = notebook;
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const file = useFiling();
  const { mutate: disconnect } = useRemoveNoteFromThreadCluster();
  const { target, title } = cover;
  const folder = target.kind === 'folder' ? target.name : null;
  const memberIds = target.kind === 'thread' ? threads.find((t) => t.id === target.threadId)?.memberIds : undefined;

  useEffect(() => {
    if (!note || !homeSpaceId) return undefined;
    if (folder) {
      const page = { ...note, id: note.id };
      setPageRemoval({
        notebook: title,
        warning: null,
        run: () => {
          const out = takeOut(page, folder);
          if (!out) return;
          void file(page, folder, false, () => {
            if (putIn({ ...page, ...out }, folder)) void file({ ...page, ...out }, folder, true);
          });
        },
      });
    } else if (memberIds?.length) {
      setPageRemoval({
        notebook: title,
        warning: 'The page stays, and so do the others. Its links to them go.',
        run: () =>
          disconnect(
            { spaceId: homeSpaceId, memberIds, noteId: note.id },
            {
              onSuccess: () => toast.success(`Removed from ${title}`),
              onError: (error) => toastError(error, `Could not remove from ${title}`),
            },
          ),
      });
    }
    return () => setPageRemoval(null);
  }, [note, homeSpaceId, folder, title, memberIds, file, disconnect]);
}

export default function PageCover({
  noteId, spaceId, note,
}: {
  noteId: string | null;
  spaceId: string | null;
  /** The saved page, when it is yours to move. */
  note: NoteDetail | null;
}) {
  const notebook = useNotebooksOfPage(noteId, spaceId);
  const open = useOpenNotebook();
  usePageRemovalFor(note, notebook);
  const { cover } = notebook;
  return (
    <div className="h4-page-cover" style={paint(cover.cover)}>
      <button type="button" className="h4-page-cover__open" onClick={() => open(cover)}>
        <NotebookGlyph glyph={cover.glyph} />
        <span>{cover.title}</span>
      </button>
      <div className="h4-page-cover__tools" ref={setPageToolsHost} />
    </div>
  );
}
