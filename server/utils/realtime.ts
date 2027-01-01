/**
 * Live updates — cross-device cache invalidation, published to the Cloudflare Worker
 * (docs/REALTIME_DURABLE_OBJECTS.md).
 * Fire-and-forget; never fails the caller's HTTP response.
 */

import type { RealtimeInvalidationPayload } from '@/lib/realtime-invalidation';
import { publishToTopics } from './realtime-publish';

export type { RealtimeInvalidationPayload, RealtimeInvalidationType } from '@/lib/realtime-invalidation';

/** Channel topic for a user's cross-device sync signals. */
export function syncChannelName(userId: string): string {
  return `sync-${userId}`;
}

/**
 * Broadcast an invalidation event to all clients subscribed to the user's sync channel.
 */
export function broadcastInvalidation(userId: string, payload: RealtimeInvalidationPayload): void {
  void publishToTopics([syncChannelName(userId)], payload);
}

/** Fan-out invalidation to every member of a shared/public space (plus actor). */
export async function broadcastInvalidationToSpaceMembers(
  spaceId: string,
  payload: RealtimeInvalidationPayload,
  excludeUserId?: string,
): Promise<void> {
  const { getSpaceMemberUserIds } = await import('./shared-space-visit');
  const recipients = (await getSpaceMemberUserIds(spaceId)).filter((userId) => userId !== excludeUserId);
  void publishToTopics(recipients.map(syncChannelName), payload);
}

type SyncMutation = {
  entityType?: string;
  operation?: string;
  entityId?: string;
};

/** Coalesce a successful `/api/sync/push` batch into one invalidation (or a specific type when uniform). */
export function broadcastInvalidationForSyncPush(
  userId: string,
  mutations: SyncMutation[],
  results: Array<{ success?: boolean }>,
): void {
  const hadSuccess = results.some((r) => r.success);
  if (!hadSuccess) return;

  const successful = mutations.filter((_, i) => results[i]?.success);
  if (successful.length === 0) {
    broadcastInvalidation(userId, { type: 'sync:batch' });
    return;
  }

  if (successful.length === 1) {
    const payload = invalidationFromMutation(successful[0]);
    if (payload) {
      broadcastInvalidation(userId, payload);
      return;
    }
  }

  broadcastInvalidation(userId, { type: 'sync:batch' });
}

function invalidationFromMutation(m: SyncMutation): RealtimeInvalidationPayload | null {
  const op = m.operation;
  const id = typeof m.entityId === 'string' ? m.entityId : undefined;
  switch (m.entityType) {
    case 'note':
      if (op === 'create') return { type: 'note:created', id };
      if (op === 'update') return { type: 'note:updated', id };
      if (op === 'delete') return { type: 'note:deleted', id };
      return { type: 'note:updated', id };
    case 'thread':
      if (op === 'delete') return { type: 'thread:deleted', id };
      return { type: 'thread:updated', id };
    case 'space':
      return { type: 'space:updated', id };
    default:
      return null;
  }
}
