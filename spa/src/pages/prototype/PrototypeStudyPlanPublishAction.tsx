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
 * Publish, Later (a time ahead), or Send for review when the church reviews this person's posts
 * first. A channel that already has the plan says so and offers Open; one where it is waiting
 * says for what, and can take it back. Any number of channels can each get the plan.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { toast } from '@/utils/toast';
import { prototypeNoteRouteTo } from '@/lib/prototype-path';
import { toastError } from '../../lib/error-copy';
import {
  defaultPublishAt,
  formatPublishAt,
  toDateTimeLocal,
  useChurchContentActions,
} from '../../hooks/queries/useChurchContent';
import {
  publishPlanChannelsQueryKeyPrefix,
  usePublishPlanChannels,
  usePublishStudyPlanToChannel,
  type PublishPlanChannel,
  type PublishStudyPlanResult,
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
  const queryClient = useQueryClient();
  const { ensureSidebarExpanded } = useProtoShell();
  const [open, setOpen] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  /** The Later picker's value, or null while it is closed. */
  const [later, setLater] = useState<string | null>(null);
  const channelsQuery = usePublishPlanChannels(enabled, threadId);
  const publish = usePublishStudyPlanToChannel();
  const contentAction = useChurchContentActions();
  const channels = useMemo(() => channelsQuery.data?.channels ?? [], [channelsQuery.data]);
  const busy = publish.isPending || contentAction.isPending;

  // Default to the first channel that has neither the plan nor a wait on it.
  const picked: PublishPlanChannel | null =
    channels.find((c) => c.id === pickedId) ??
    channels.find((c) => !c.publishedCopy && !c.pending) ??
    channels[0] ??
    null;

  if (!enabled || channels.length === 0) return null;

  const close = () => {
    setOpen(false);
    setLater(null);
  };

  const openCopy = (channelId: string, noteId: string | null | undefined) => {
    if (!noteId) return;
    ensureSidebarExpanded();
    navigate({
      to: prototypeNoteRouteTo(),
      params: { noteId: noteParamSlug(noteId) },
      search: { space: toPrototypeSpaceSearchParam(channelId) },
    });
  };

  const announce = (result: PublishStudyPlanResult, channel: PublishPlanChannel) => {
    const where = channels.find((c) => c.id === result.channelSpaceId)?.title ?? channel.title;
    if (result.status === 'in_review') {
      toast.success(`Sent for review. It goes to ${where} once a pastor or admin approves it.`);
      return;
    }
    if (result.status === 'scheduled') {
      toast.success(`Scheduled for ${where}, ${formatPublishAt(result.publishAt)}`);
      return;
    }
    const action = result.firstNoteId
      ? { label: 'Open', onAction: () => openCopy(result.channelSpaceId, result.firstNoteId) }
      : undefined;
    toast.success(
      result.alreadyPublished ? `This plan is already in ${where}` : `Published to ${where}`,
      action ? { action } : undefined,
    );
  };

  const run = (channel: PublishPlanChannel, publishAt: string | null) => {
    close();
    publish.mutate(
      { threadId, channelSpaceId: channel.id, publishAt },
      {
        onSuccess: (result) => announce(result, channel),
        onError: (err) => toastError(err, 'Could not publish this plan'),
      },
    );
  };

  /** Take back, or send out early, what is waiting: the Content list's own actions. */
  const actOnPending = (type: 'withdraw' | 'publish-now', channel: PublishPlanChannel) => {
    const submissionId = channel.pending?.submissionId;
    if (!submissionId) return;
    close();
    contentAction.mutate(
      { type, submissionId },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: [...publishPlanChannelsQueryKeyPrefix] });
          toast.success(type === 'withdraw' ? `Taken back from ${channel.title}` : `Published to ${channel.title}`);
        },
        onError: (err) => toastError(err, type === 'withdraw' ? 'Could not take it back' : 'Could not publish this plan'),
      },
    );
  };

  const button = (label: string, onClick: () => void, primary = false, disabled = false) => (
    <button
      type="button"
      className={`proto-shared-thread-action${primary ? ' proto-shared-thread-action--primary' : ''}`}
      disabled={busy || disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {label}
    </button>
  );

  const review = Boolean(picked?.approvalRequired);
  const steps = stepsPhrase(stepCount);
  let note: string;
  let actions: ReactNode;
  let picker: ReactNode = null;
  if (!picked) {
    note = '';
    actions = null;
  } else if (picked.publishedCopy) {
    note = `This plan is already in ${picked.title}. Pick another channel to publish it there too.`;
    actions = button(`Open in ${picked.title}`, () => {
      close();
      openCopy(picked.id, picked.publishedCopy?.firstNoteId);
    });
  } else if (picked.pending?.status === 'in_review') {
    note = picked.pending.publishAt
      ? `Waiting for a pastor or admin to approve it. Then it goes to ${picked.title}, ${formatPublishAt(picked.pending.publishAt)}.`
      : `Waiting for a pastor or admin to approve it. Then it goes to ${picked.title}.`;
    actions = button('Take back', () => actOnPending('withdraw', picked));
  } else if (picked.pending?.status === 'scheduled') {
    note = `Goes to ${picked.title}, ${formatPublishAt(picked.pending.publishAt)}. Everyone who follows it gets ${steps} then.`;
    actions = (
      <>
        {button('Take back', () => actOnPending('withdraw', picked))}
        {button('Publish now', () => actOnPending('publish-now', picked), true)}
      </>
    );
  } else if (later !== null) {
    note = review
      ? `Pick when it goes to ${picked.title}. A pastor or admin approves it first.`
      : `Pick when everyone who follows ${picked.title} gets ${steps}.`;
    picker = (
      <input
        type="datetime-local"
        className="proto-plan-publish__when"
        aria-label={`When to publish to ${picked.title}`}
        value={later}
        min={toDateTimeLocal(new Date())}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setLater(e.target.value)}
      />
    );
    actions = (
      <>
        {button('Back', () => setLater(null))}
        {button(
          review ? 'Send for review' : 'Schedule',
          () => {
            const at = new Date(later);
            if (!Number.isNaN(at.getTime())) run(picked, at.toISOString());
          },
          true,
          !later,
        )}
      </>
    );
  } else {
    note = review
      ? `Your church reviews channel posts first. Once a pastor or admin approves it, everyone who follows ${picked.title} gets ${steps}.`
      : `Everyone who follows ${picked.title} gets ${steps} now, to walk at their own pace. Your copy stays in your study.`;
    actions = (
      <>
        {button('Later', () => setLater(toDateTimeLocal(defaultPublishAt())))}
        {button(review ? 'Send for review' : 'Publish', () => run(picked, null), true)}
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
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          if (open) close();
          else setOpen(true);
        }}
      >
        {publish.isPending ? 'Publishing…' : 'Publish to a channel'}
      </button>
      <PrototypeSidebarRowMenuPopover
        open={open}
        rowRef={rootRef}
        triggerRootRef={rootRef}
        minWidth={TRIGGER_ANCHOR_MIN_WIDTH}
        onDismiss={close}
        aria-label="Publish to"
      >
        <div className="proto-menu-section" role="group" aria-label="Publish to">
          <p className="proto-menu-section-label">Publish to</p>
          {channels.map((channel) => {
            const isPicked = picked?.id === channel.id;
            const status = channel.publishedCopy
              ? 'Already here'
              : channel.pending?.status === 'in_review'
                ? 'In review'
                : channel.pending?.status === 'scheduled'
                  ? 'Scheduled'
                  : null;
            return (
              <button
                key={channel.id}
                type="button"
                role="menuitemradio"
                aria-checked={isPicked}
                className="proto-menu-item"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  setPickedId(channel.id);
                  setLater(null);
                }}
              >
                <span className="proto-menu-item__icon" aria-hidden>
                  <Icon name="rss" size={PROTO_TOOLBAR_ICON_SIZE} />
                </span>
                <span className="proto-menu-item__label">{channel.title}</span>
                {status ? <span className="proto-plan-publish__has">{status}</span> : null}
                {isPicked ? (
                  <span className="proto-menu-item__check" aria-hidden>
                    <Icon name="check" size={PROTO_MENU_CHECK_ICON_SIZE} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {picked ? (
          <div className="proto-menu-section">
            <p className="proto-plan-publish__note">{note}</p>
            {picker}
            <div className="proto-plan-publish__actions">{actions}</div>
          </div>
        ) : null}
      </PrototypeSidebarRowMenuPopover>
    </div>
  );
}
