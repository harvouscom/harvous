import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/utils/toast';
import { useCreateFolderRegistryLabel } from '../../hooks/mutations/usePrototypeFolderRegistry';
import { useUpdateNote } from '../../hooks/mutations/useUpdateNote';
import { ownFoldersQueryKey } from '../../hooks/queries/useOwnFolders';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { toastError } from '../../lib/error-copy';
import { putIn, takeOut, type Filed } from './filing';

export function useFiling() {
  const queryClient = useQueryClient();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { mutateAsync: keepNotebook } = useCreateFolderRegistryLabel();
  const { mutateAsync: save } = useUpdateNote();

  const file = useCallback(
    async (page: Filed & { id: string }, name: string, inside: boolean, undo?: () => void) => {
      const filing = (inside ? putIn : takeOut)(page, name);
      if (!filing || !homeSpaceId) return false;
      try {
        /* Named first, so the notebook stays on the shelf even when its last page leaves. */
        await keepNotebook({ spaceId: homeSpaceId, folderName: name }).catch((error) => {
          /* Offline, the page's own change still waits its turn. */
          if (navigator.onLine) throw error;
        });
        await save({ noteId: page.id, ...filing, bumpUpdatedAt: false });
        await queryClient.invalidateQueries({ queryKey: ownFoldersQueryKey(homeSpaceId) });
        toast.success(
          inside ? `Added to ${name}` : `Removed from ${name}`,
          undo ? { action: { label: 'Undo', onAction: undo } } : undefined,
        );
        return true;
      } catch (error) {
        toastError(error, inside ? `Could not add to ${name}` : `Could not remove from ${name}`);
        return false;
      }
    },
    [homeSpaceId, keepNotebook, queryClient, save],
  );
  return file;
}
