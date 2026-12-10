/**
 * "Publish to a channel" — on a study plan in your own study, for church staff.
 *
 * Staff add a plan to My Home (from Discover, a shared link, or their own) and hand it to
 * their congregation as a study plan in a channel they lead. Renders nothing for anyone who
 * leads no channel, so it never shows outside church staff. The destinations are a menu
 * anchored to the button, the same popover every other thread action uses.
 *
 * The menu confirms before anything goes out (Derek, Dec 10 2026, canvas "How a published study
 * plan reaches the congregation", Publishing: A): pick the channel, read who gets what, then
 * Publish. It says before the tap, not after it, when the plan is already in a channel and when
 * the church reviews posts first, and the success toast offers Open.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { toast } from '@/utils/toast';
import { prototypeNoteRouteTo } from '@/lib/prototype-path';
import { toastError } from '../../lib/error-copy';
import {
  usePublishPlanChannels,
  usePublishStudyPlanToChannel,
  type PublishPlanChannel,
} from '../../hooks/mutations/usePublishStudyPlanToChannel';
import { toPrototypeSpaceSearchParam } from '../../utils/prototype-space-api-id';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { noteParamSlug } from './proto-route-slugs';
import PrototypeSidebarRowMenuPopover, { TRIGGER_ANCHOR_MIN_WIDTH } from './PrototypeSidebarRowMenuPopover';
import { PROTO_MENU_CHECK_ICON_SIZE, PROTO_TOOLBAR_ICON_SIZE } from './proto-toolbar-tokens';

function stepsPhrase(count: number | undefined): string {
  if (!count || count <= 0) return 'every step';
  return count === 1 ? 'its one step' : `all ${count} steps`;
}

export default function PrototypeStudyPlanPublishAction({
  threadId,
  enabled,
  stepCount,
}: {
  threadId: string;
  /** Only a study plan in the viewer's own study. */
  enabled: boolean;
  /** The plan's step count, for the confirm's sentence. */
  stepCount?: number;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const { ensureSidebarExpanded } = useProtoShell();
  const [open, setOpen] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const channelsQuery = usePublishPlanChannels(enabled, threadId);
  const publish = usePublishStudyPlanToChannel();
  const channels = useMemo(() => channelsQuery.data?.channels ?? [], [channelsQuery.data]);

  /* One copy per plan per person today (`Threads_copiedFromThread_unique`), so once the plan is
     in a channel the others can't take it. Say where it is rather than letting a tap fail. */
  const holder = channels.find((c) => c.publishedCopy) ?? null;
  const picked: PublishPlanChannel | null =
    holder ?? channels.find((c) => c.id === pickedId) ?? channels[0] ?? null;

  if (!enabled || channels.length === 0) return null;

  const openCopy = (channelId: string, noteId: string | null | undefined) => {
    if (!noteId) return;
    ensureSidebarExpanded();
    navigate({
      to: prototypeNoteRouteTo(),
      params: { noteId: noteParamSlug(noteId) },
      search: { space: toPrototypeSpaceSearchParam(channelId) },
    });
  };

  const run = (channel: PublishPlanChannel) => {
    setOpen(false);
    publish.mutate(
      { threadId, channelSpaceId: channel.id },
      {
        onSuccess: (result) => {
          const where = channels.find((c) => c.id === result.channelSpaceId)?.title ?? channel.title;
          const action = result.firstNoteId
            ? { label: 'Open', onAction: () => openCopy(result.channelSpaceId, result.firstNoteId) }
            : undefined;
          toast.success(
            result.alreadyPublished ? `This plan is already in ${where}` : `Published to ${where}`,
            action ? { action } : undefined,
          );
        },
        onError: (err) => toastError(err, 'Could not publish this plan'),
      },
    );
  };

  let note: string;
  let actions: ReactNode;
  if (holder) {
    note = `This plan is already in ${holder.title}. For now a plan goes to one channel.`;
    actions = (
      <button
        type="button"
        className="proto-shared-thread-action"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(false);
          openCopy(holder.id, holder.publishedCopy?.firstNoteId);
        }}
      >
        Open in {holder.title}
      </button>
    );
  } else if (picked?.approvalRequired) {
    note = 'Your church reviews channel posts first. Ask an admin or pastor to publish this plan.';
    actions = (
      <button
        type="button"
        className="proto-shared-thread-action"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(false);
        }}
      >
        Close
      </button>
    );
  } else {
    note = `Everyone who follows ${picked?.title ?? 'the channel'} gets ${stepsPhrase(stepCount)} now, to walk at their own pace. Your copy stays in your study.`;
    actions = (
      <>
        <button
          type="button"
          className="proto-shared-thread-action"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="proto-shared-thread-action proto-shared-thread-action--primary"
          disabled={!picked || publish.isPending}
          onClick={(e) => {
            e.stopPropagation();
            if (picked) run(picked);
          }}
        >
          Publish
        </button>
      </>
    );
  }

  return (
    <div className="proto-shared-thread-drilldown__actions proto-shared-thread-drilldown__actions--single" ref={rootRef}>
      <button
        type="button"
        className="proto-shared-thread-action"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={publish.isPending}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {publish.isPending ? 'Publishing…' : 'Publish to a channel'}
      </button>
      <PrototypeSidebarRowMenuPopover
        open={open}
        rowRef={rootRef}
        triggerRootRef={rootRef}
        minWidth={TRIGGER_ANCHOR_MIN_WIDTH}
        onDismiss={() => setOpen(false)}
        aria-label="Publish to"
      >
        <div className="proto-menu-section" role="group" aria-label="Publish to">
          <p className="proto-menu-section-label">Publish to</p>
          {channels.map((channel) => {
            const isPicked = picked?.id === channel.id;
            const has = Boolean(channel.publishedCopy);
            const locked = Boolean(holder) && !has;
            return (
              <button
                key={channel.id}
                type="button"
                role="menuitemradio"
                aria-checked={isPicked}
                className="proto-menu-item"
                disabled={publish.isPending || locked}
                onClick={(e) => {
                  e.stopPropagation();
                  setPickedId(channel.id);
                }}
              >
                <span className="proto-menu-item__icon" aria-hidden>
                  <Icon name="rss" size={PROTO_TOOLBAR_ICON_SIZE} />
                </span>
                <span className="proto-menu-item__label">{channel.title}</span>
                {has ? <span className="proto-plan-publish__has">Already here</span> : null}
                {isPicked && !has ? (
                  <span className="proto-menu-item__check" aria-hidden>
                    <Icon name="check" size={PROTO_MENU_CHECK_ICON_SIZE} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="proto-menu-section">
          <p className="proto-plan-publish__note">{note}</p>
          <div className="proto-plan-publish__actions">{actions}</div>
        </div>
      </PrototypeSidebarRowMenuPopover>
    </div>
  );
}
