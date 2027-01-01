import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { useNavigation } from '../../hooks/queries/useNavigation';
import { useOwnFolders } from '../../hooks/queries/useOwnFolders';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { parentForSpace } from '../../layouts/proto-location';
import { normalizePrototypeApiSpaceId } from '../../utils/prototype-space-api-id';
import { NOTEBOOK_PARAM, openedFrom } from './open-notebook';
import { notebooksOfPage, type Notebook } from './shelf';

export function useNotebooksOfPage(noteId: string | null, spaceId: string | null) {
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { composeSeed } = useProtoShell();
  const navigation = useNavigation().data;
  const threads = usePrototypeStudyThreads(homeSpaceId ?? undefined).data ?? [];
  const folders = useOwnFolders().data ?? [];
  return {
    ...notebooksOfPage({ noteId, spaceId, navigation, threads, folders, openedFrom: openedFrom(), startedIn: composeSeed?.primaryCollection, now: new Date() }),
    threads,
    folders,
  };
}

/** Opens a notebook from a page that lies in it. */
export function useOpenNotebook() {
  const navigate = useNavigate();
  const switchToSpace = useSwitchToSpace();
  return useCallback(
    ({ target }: Notebook) => {
      const own = target.kind === 'thread' ? target.threadId : target.kind === 'folder' ? target.id : 'year';
      void navigate({
        to: prototypeHomeRouteTo(),
        search: target.kind === 'space' ? {} : { [NOTEBOOK_PARAM]: own },
      } as any);
      if (target.kind === 'space') {
        switchToSpace(normalizePrototypeApiSpaceId(target.space.id) ?? target.space.id, parentForSpace(target.space));
      } else {
        switchToSpace(null);
      }
    },
    [navigate, switchToSpace],
  );
}
