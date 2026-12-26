/**
 * Who may open a live-updates topic (docs/REALTIME_DURABLE_OBJECTS.md).
 *
 * The TypeScript form of `harvous_realtime_topic_allowed` in supabase/realtime-authorization.sql.
 * Until the apps are off Supabase Realtime, a change to one belongs in both.
 */
import { and, db, eq, first, isNull, Notes, SpaceMemberships, SpaceNotes } from '../db';

const SPACE_PREFIX = 'space-';
const NOTE_PREFIX = 'note-';

/** Topics that list who is there. A `sync-` topic only carries messages from the API. */
export function realtimeTopicHasPresence(topic: string): boolean {
  return topic.startsWith(SPACE_PREFIX) || topic.startsWith(NOTE_PREFIX);
}

export async function isRealtimeTopicAllowed(userId: string, topic: string): Promise<boolean> {
  if (!userId || !topic) return false;
  if (topic === `sync-${userId}`) return true;

  if (topic.startsWith(SPACE_PREFIX)) {
    const spaceId = topic.slice(SPACE_PREFIX.length);
    const membership = first(
      await db
        .select({ spaceId: SpaceMemberships.spaceId })
        .from(SpaceMemberships)
        .where(and(eq(SpaceMemberships.userId, userId), eq(SpaceMemberships.spaceId, spaceId)))
        .limit(1),
    );
    return Boolean(membership);
  }

  if (topic.startsWith(NOTE_PREFIX)) {
    const noteId = topic.slice(NOTE_PREFIX.length);
    const own = first(
      await db
        .select({ id: Notes.id })
        .from(Notes)
        .where(and(eq(Notes.id, noteId), eq(Notes.userId, userId)))
        .limit(1),
    );
    if (own) return true;
    const shared = first(
      await db
        .select({ noteId: SpaceNotes.noteId })
        .from(SpaceNotes)
        .innerJoin(SpaceMemberships, eq(SpaceMemberships.spaceId, SpaceNotes.spaceId))
        .where(
          and(eq(SpaceNotes.noteId, noteId), isNull(SpaceNotes.removedAt), eq(SpaceMemberships.userId, userId)),
        )
        .limit(1),
    );
    return Boolean(shared);
  }

  return false;
}
