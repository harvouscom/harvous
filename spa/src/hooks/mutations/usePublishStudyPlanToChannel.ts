/**
 * Publish a study plan from your own study into a church channel you lead.
 * An independent copy: the Home plan stays yours (see server/utils/study-plan-publish.ts).
 *
 * One copy per plan per channel: a second tap into the same channel comes back
 * `alreadyPublished`. With a time ahead (Later), or when the church reviews the caller's posts
 * first, it comes back `scheduled` or `in_review` and goes out later.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-react';
import { api } from '../../lib/api';
import { useAuthReady } from '../useAuthReady';
import { navigationQueryKeyPrefix } from '../queries/useNavigation';
import { spaceGroupThreadsQueryKey } from '../queries/useSpaceGroupThreads';

export type PublishPlanChannel = {
  id: string;
  title: string;
  orgId: string | null;
  /** The caller's church reviews channel posts first, and the caller can't approve. */
  approvalRequired?: boolean;
  /** This plan is already in this channel (the caller's own copy of it). */
  publishedCopy?: { threadId: string; firstNoteId: string | null } | null;
  /** This plan is waiting to go to this channel: for a pastor, or for its time. */
  pending?: { submissionId: string; status: 'in_review' | 'scheduled'; publishAt: string | null } | null;
};

export type PublishStudyPlanResult = {
  success: boolean;
  status: 'published' | 'scheduled' | 'in_review';
  channelSpaceId: string;
  /** Present once published. */
  threadId?: string;
  noteCount?: number;
  alreadyPublished?: boolean;
  pinned?: boolean;
  firstNoteId?: string | null;
  /** Present while waiting. */
  submissionId?: string;
  publishAt?: string | null;
};

const publishPlanChannelsKeyPrefix = ['publish-plan-channels'] as const;

/**
 * Church channels the viewer leads. Empty for everyone who is not church staff. With the plan's
 * id, each channel also says whether it already holds this plan.
 */
export const publishPlanChannelsQueryKeyPrefix = publishPlanChannelsKeyPrefix;

export function usePublishPlanChannels(enabled: boolean, threadId?: string) {
  const { userId } = useAuth();
  const authReady = useAuthReady();
  return useQuery({
    queryKey: [...publishPlanChannelsKeyPrefix, userId ?? 'none', threadId ?? null],
    enabled: enabled && authReady && !!userId,
    queryFn: () =>
      api.get<{ channels: PublishPlanChannel[] }>(
        threadId
          ? `/api/church/publish-plan/channels?threadId=${encodeURIComponent(threadId)}`
          : '/api/church/publish-plan/channels',
      ),
    staleTime: 5 * 60_000,
  });
}

export function usePublishStudyPlanToChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      threadId,
      channelSpaceId,
      publishAt,
    }: {
      threadId: string;
      channelSpaceId: string;
      /** A time ahead (Later). Omitted or null: now, or as soon as it is approved. */
      publishAt?: string | null;
    }) =>
      api.post<PublishStudyPlanResult>(`/api/threads/${encodeURIComponent(threadId)}/publish-to-channel`, {
        channelSpaceId,
        publishAt: publishAt ?? null,
      }),
    onSuccess: (result) => {
      // The menu's "already here" and "waiting" marks come from this list, and the Content list shows what waits.
      void queryClient.invalidateQueries({ queryKey: [...publishPlanChannelsKeyPrefix] });
      void queryClient.invalidateQueries({ queryKey: ['church-content'] });
      if (result.status !== 'published' || result.alreadyPublished) return;
      void queryClient.invalidateQueries({ queryKey: [...navigationQueryKeyPrefix] });
      void queryClient.invalidateQueries({ queryKey: spaceGroupThreadsQueryKey(result.channelSpaceId) });
      void queryClient.invalidateQueries({ queryKey: ['space', result.channelSpaceId, 'bootstrap'] });
      void queryClient.invalidateQueries({ queryKey: ['church-feed'] });
    },
  });
}
