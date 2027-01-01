/** The folders you made, which Harvous 4 shows as notebooks. Ones Harvous filed by itself are left out. */
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { normalizePrototypeApiSpaceId } from '../../utils/prototype-space-api-id';
import { useAuthReady } from '../useAuthReady';
import { usePrototypeHomeSpaceId } from '../usePrototypeHomeSpaceId';

export type OwnFolderPage = { id: string; title: string | null; content: string | null; startedFrom?: string | null; updatedAt: string | null };
export type OwnFolder = { name: string; updatedAt: string | null; pages: OwnFolderPage[] };

/** Under the home space, so whatever refreshes what is drawn from your notes refreshes this too. */
export const ownFoldersQueryKey = (homeSpaceId: string | null | undefined) =>
  ['prototype', 'space', normalizePrototypeApiSpaceId(homeSpaceId ?? undefined), 'own-folders'] as const;

export function useOwnFolders() {
  const authReady = useAuthReady();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  return useQuery({
    queryKey: ownFoldersQueryKey(homeSpaceId),
    enabled: authReady && Boolean(homeSpaceId),
    queryFn: async () => (await api.get<{ folders: OwnFolder[] }>('/api/notebooks/folders')).folders ?? [],
  });
}
