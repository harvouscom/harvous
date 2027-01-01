/** Starting a notebook: a blank one, one that is ready, or one with other people in it. */
import { useCallback, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { toast } from '@/utils/toast';
import { useCreateFolderRegistryLabel } from '../../hooks/mutations/usePrototypeFolderRegistry';
import { useCreateSharedSpace } from '../../hooks/mutations/useCreateSharedSpace';
import { useCreateSimpleNote } from '../../hooks/mutations/useCreateSimpleNote';
import { ownFoldersQueryKey, useOwnFolders, type OwnFolder } from '../../hooks/queries/useOwnFolders';
import { useSubscriptionStatus } from '../../hooks/queries/useSubscriptionStatus';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { parentForSpace } from '../../layouts/proto-location';
import { toastError } from '../../lib/error-copy';
import { buildVotdScripturePillHtml } from '../../lib/votd-scripture-pill-html';
import { NOTEBOOK_PARAM } from './open-notebook';
import { folderId, type Cover } from './shelf';
import { freeName, starterOf, type Starter, type StarterPage } from './starters';

const SPACE_COLOR: Record<Cover, string> = {
  orange: 'orange', pink: 'pink', purple: 'purple', ochre: 'yellow', blue: 'blue', green: 'green', ink: 'blue',
};

export function starterPageHtml(page: StarterPage): string {
  const ask = page.ask.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `${buildVotdScripturePillHtml(page.passage, getEffectiveDefaultTranslation())}<p><em>${ask}</em></p><p></p>`;
}

export function useStartNotebook() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const switchToSpace = useSwitchToSpace();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const folders = useOwnFolders().data;
  const canShare = useSubscriptionStatus().data?.hasSharedSpaces === true;
  const { mutateAsync: keep } = useCreateFolderRegistryLabel();
  const { mutateAsync: createSpace } = useCreateSharedSpace();
  const { mutateAsync: createPage } = useCreateSimpleNote();
  const [busy, setBusy] = useState(false);

  const open = useCallback(
    (name: string) => void navigate({ to: prototypeHomeRouteTo(), search: { [NOTEBOOK_PARAM]: folderId(name) } } as any),
    [navigate],
  );

  /** The same name opens the notebook you have. A ready one you already took opens too. */
  const start = useCallback(
    async (wanted: string, starter?: Starter): Promise<boolean> => {
      if (busy || !homeSpaceId) return false;
      const names = (folders ?? []).map((folder) => folder.name);
      const mine = starter
        ? folders?.find((folder) => starterOf(folder.name, folder.pages)?.id === starter.id)
        : folders?.find((folder) => folderId(folder.name) === folderId(wanted));
      if (mine) {
        open(mine.name);
        return true;
      }
      const name = starter ? freeName(wanted, names) : wanted;
      setBusy(true);
      try {
        await keep({ spaceId: homeSpaceId, folderName: name });
        const key = ownFoldersQueryKey(homeSpaceId);
        queryClient.setQueryData<OwnFolder[]>(key, (now) => [{ name, updatedAt: null, pages: [] }, ...(now ?? [])]);
        void queryClient.invalidateQueries({ queryKey: key });
        open(name);
        return true;
      } catch (error) {
        toastError(error, 'Could not start that notebook');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, folders, homeSpaceId, keep, open, queryClient],
  );

  const startBlank = useCallback(
    () => start(freeName('New notebook', (folders ?? []).map((folder) => folder.name))),
    [folders, start],
  );

  /** A group needs the same pages in front of everyone, so here they are written at once, first page on top. */
  const startTogether = useCallback(
    async (title: string, starter?: Starter): Promise<boolean> => {
      if (busy) return false;
      if (!canShare) {
        void navigate({ to: '/upgrade' as any });
        return true;
      }
      setBusy(true);
      try {
        const { space } = await createSpace({ title, color: starter ? SPACE_COLOR[starter.cover] : 'blue' });
        let missed = 0;
        for (const page of [...(starter?.pages ?? [])].reverse()) {
          await createPage({
            spaceId: space.id, title: page.title, content: starterPageHtml(page), allowOffline: false,
            startedFromTemplateId: page.id, startedFromTemplateName: starter!.title, canonicalHomeSpaceId: homeSpaceId,
          }).catch(() => { missed += 1; });
        }
        if (missed) toast.error(missed === 1 ? 'One page did not come along' : `${missed} pages did not come along`);
        switchToSpace(space.id, parentForSpace({}));
        return true;
      } catch (error) {
        toastError(error, 'Could not start that notebook');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, canShare, createPage, createSpace, homeSpaceId, navigate, switchToSpace],
  );

  return { start, startBlank, startTogether, busy, names: folders?.map((folder) => folder.name) ?? [] };
}
