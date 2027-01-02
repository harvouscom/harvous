/** The other way to start an empty page, one quiet line that goes once something is written. */
import { useState } from 'react';
import Icon from '@/components/react/Icon';
import { useHarvousIdentity } from '../../hooks/useHarvousIdentity';
import { offerGuestAccount } from '../../lib/guest-gate';
import PrototypeBrowseTemplatesSheet from '../prototype/PrototypeBrowseTemplatesSheet';
import type { PrototypeInspectorTemplatesSectionProps } from '../prototype/PrototypeInspectorTemplatesSection';

export default function StartFromTemplate({ templates }: { templates: PrototypeInspectorTemplatesSectionProps }) {
  const [open, setOpen] = useState(false);
  const { isGuest } = useHarvousIdentity();
  return (
    <>
      <button
        type="button"
        className="proto-blank-note-scan__btn h4-start-template"
        onClick={() => (isGuest ? offerGuestAccount('Templates') : setOpen(true))}
      >
        <Icon name="list-check" size={13} aria-hidden />
        <span>or start from a template</span>
      </button>
      <PrototypeBrowseTemplatesSheet
        open={open}
        onOpenChange={setOpen}
        spaceId={templates.spaceId}
        spaceTitle={templates.spaceTitle}
        showSpaceSection={templates.showSpaceAttachOption}
        canManageSpaceTemplates={templates.canAttachToSpace}
        canManageChurchTemplates={Boolean(templates.canManageChurchTemplates && templates.churchOrgId?.trim())}
        onApply={templates.onApply}
        placement="main-column-top-right"
      />
    </>
  );
}
