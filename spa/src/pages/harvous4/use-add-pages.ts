/** Keeping pages that just arrived together, as one notebook on the shelf. */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateFolderRegistryLabel } from '../../hooks/mutations/usePrototypeFolderRegistry';
import { useUpdateNote } from '../../hooks/mutations/useUpdateNote';
import { ownFoldersQueryKey } from '../../hooks/queries/useOwnFolders';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';

export function useAddPagesToNotebook() {
  const queryClient = useQueryClient();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { mutateAsync: keep } = useCreateFolderRegistryLabel();
  const { mutateAsync: save } = useUpdateNote();
  return useCallback(
    async (name: string, noteIds: string[]) => {
      if (!homeSpaceId) return;
      await keep({ spaceId: homeSpaceId, folderName: name });
      for (const noteId of noteIds) {
        await save({ noteId, primaryCollection: name, secondaryCollections: [], collectionUserOverride: true, bumpUpdatedAt: false });
      }
      await queryClient.invalidateQueries({ queryKey: ownFoldersQueryKey(homeSpaceId) });
    },
    [homeSpaceId, keep, queryClient, save],
  );
}
