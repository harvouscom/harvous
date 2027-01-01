/** Opening your note on a church service or a group's gathering, or starting one for it. */
import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo, prototypeNoteRouteTo } from '@/lib/prototype-path';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import {
  buildStarterContent,
  starterFolderForSermon,
  starterNoteTitle,
  type ChurchSermon,
} from '../../lib/church-services';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { noteParamSlug } from './proto-route-slugs';

export function useServiceNote(homeSpaceId: string | null) {
  const navigate = useNavigate();
  const { isMobileSidebar, closeDrawer, beginPrototypeComposeSession } = useProtoShell();

  const afterNav = useCallback(() => {
    if (isMobileSidebar) closeDrawer({ preserveHistory: true });
  }, [closeDrawer, isMobileSidebar]);

  const openNote = useCallback(
    (noteId: string) => {
      navigate({
        to: prototypeNoteRouteTo(),
        params: { noteId: noteParamSlug(noteId) },
      });
      afterNav();
    },
    [afterNav, navigate],
  );

  const takeNotes = useCallback(
    (svc: ChurchSermon) => {
      // Already wrote something for this service — open it rather than making
      // a second one. The server resolved this from the viewer's own note row.
      if (svc.viewerNoteId) {
        openNote(svc.viewerNoteId);
        return;
      }
      if (!homeSpaceId) return;

      // Series → folder, so eight weeks of one study land together instead of
      // scattering across whatever each week's text happened to be about.
      const folder = starterFolderForSermon(svc);

      // Opens the editor now and creates the row behind it — the seed rides into
      // `persistDraftNote` rather than blocking on a create round trip.
      //
      // `startedFromServiceId` is this row's own service, so lineage works per
      // context with no special casing: a Youth row starts a Youth-lineage note.
      beginPrototypeComposeSession({
        targetSpaceId: homeSpaceId,
        seed: {
          title: starterNoteTitle(svc),
          contentHtml: buildStarterContent(svc, getEffectiveDefaultTranslation()),
          startedFromServiceId: svc.id,
          startedFromServiceTitle: svc.title,
          ...(folder
            ? {
                primaryCollection: folder,
                // "Chosen, not guessed" — whoever planned the series named this
                // grouping. Also what stops the auto-folder pass overwriting it.
                collectionUserOverride: true,
              }
            : {}),
          ...(svc.starter
            ? {
                startedFromTemplateId: svc.starter.templateId,
                startedFromTemplateName: svc.starter.templateName,
              }
            : {}),
        },
      });
      afterNav();
      navigate({ to: prototypeHomeRouteTo() });
    },
    [afterNav, beginPrototypeComposeSession, homeSpaceId, navigate, openNote],
  );

  return { openNote, takeNotes };
}
