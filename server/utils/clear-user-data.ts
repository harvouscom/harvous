/**
 * "Clear all data" in Settings: everything someone made or did in Harvous goes, and the account
 * stays (`DELETE /api/user/clear-data`).
 *
 * The screen promises notes, folders, highlights, and reading and review history, so each has to
 * be named here. The note cascade alone is not enough: it finds rows through a note, and the
 * records below often have none. A chapter read, a highlight made while reading and a review
 * question about that highlight all outlived a clear until January 2027.
 *
 * What stays is listed, with reasons, in `__tests__/clear-user-data.test.ts`. A new per-user
 * table fails that test until someone decides which side it is on.
 *
 * Unlike deleting an account, the first failure stops the run and reaches the caller, which
 * tells the person it did not work. Every step is safe to repeat.
 */
import {
  db,
  Challenges,
  ImportSessionItems,
  ImportSessions,
  Members,
  NoteChatOrigins,
  NoteConnections,
  NoteFingerprints,
  Notes,
  NoteVisitEvents,
  ReadingEvents,
  RecallEvents,
  ReviewEvents,
  ReviewItems,
  SpaceInvites,
  SpaceMemberships,
  Spaces,
  StudyThreadEntries,
  StudyThreadMemberOrders,
  StudyThreadShares,
  Tags,
  ThreadProgress,
  Threads,
  UserMetadata,
  UserNodeStates,
  VerseStickers,
  eq,
} from '../db';
import { nowISO } from '../db/dates';
import { deleteNotesCascadeForUser } from './delete-note-cascade';
import { isPgUndefinedRelation } from './pg-undefined-relation';
import { deleteSearchEventsForUser } from './record-search-event';
import { recordDeletedEntities } from './sync-deletion-log';

/** A table this database does not have yet holds nothing to clear. */
async function ifTableExists(table: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!isPgUndefinedRelation(error, table)) throw error;
  }
}

export async function clearUserData(userId: string): Promise<void> {
  const notes = await db.select({ id: Notes.id }).from(Notes).where(eq(Notes.userId, userId));
  const highlights = await db
    .select({ id: StudyThreadEntries.id })
    .from(StudyThreadEntries)
    .where(eq(StudyThreadEntries.userId, userId));
  const threads = await db.select({ id: Threads.id }).from(Threads).where(eq(Threads.userId, userId));

  await deleteNotesCascadeForUser(userId, notes.map((row) => row.id));
  await db.delete(Threads).where(eq(Threads.userId, userId));

  const spaces = await db.select({ id: Spaces.id }).from(Spaces).where(eq(Spaces.userId, userId));
  for (const space of spaces) {
    await db.delete(SpaceMemberships).where(eq(SpaceMemberships.spaceId, space.id));
    await db.delete(SpaceInvites).where(eq(SpaceInvites.spaceId, space.id));
    // Hygiene deletes on the frozen v1 tables (kept until they are dropped)
    await db.delete(Members).where(eq(Members.spaceId, space.id));
  }
  // Own membership rows in spaces owned by other people.
  await db.delete(SpaceMemberships).where(eq(SpaceMemberships.userId, userId));
  await db.delete(Members).where(eq(Members.userId, userId));
  await db.delete(Spaces).where(eq(Spaces.userId, userId));
  await db.delete(Tags).where(eq(Tags.userId, userId));

  // A highlight made while reading has no parent note, so the cascade above never sees it.
  await db.delete(StudyThreadEntries).where(eq(StudyThreadEntries.userId, userId));
  await ifTableExists('VerseStickers', () => db.delete(VerseStickers).where(eq(VerseStickers.userId, userId)));

  // Side records of notes and threads that are gone: links between them, their order, public links,
  // the card from an AI chat, and the copies an import keeps of what it brought in.
  await ifTableExists('NoteConnections', () => db.delete(NoteConnections).where(eq(NoteConnections.userId, userId)));
  await ifTableExists('StudyThreadMemberOrders', () =>
    db.delete(StudyThreadMemberOrders).where(eq(StudyThreadMemberOrders.userId, userId)),
  );
  await ifTableExists('StudyThreadShares', () =>
    db.delete(StudyThreadShares).where(eq(StudyThreadShares.userId, userId)),
  );
  await ifTableExists('ThreadProgress', () => db.delete(ThreadProgress).where(eq(ThreadProgress.userId, userId)));
  await ifTableExists('NoteChatOrigins', () => db.delete(NoteChatOrigins).where(eq(NoteChatOrigins.userId, userId)));
  await ifTableExists('ImportSessionItems', () =>
    db.delete(ImportSessionItems).where(eq(ImportSessionItems.userId, userId)),
  );
  await ifTableExists('ImportSessions', () => db.delete(ImportSessions).where(eq(ImportSessions.userId, userId)));

  // Reading: every chapter opened, and the place "continue reading" would go back to.
  await ifTableExists('ReadingEvents', () => db.delete(ReadingEvents).where(eq(ReadingEvents.userId, userId)));
  await db
    .update(UserMetadata)
    .set({ lastReadPosition: null, updatedAt: nowISO() })
    .where(eq(UserMetadata.userId, userId));

  // What is left of these is about verses, chapters, or other people's notes.
  await ifTableExists('NoteVisitEvents', () => db.delete(NoteVisitEvents).where(eq(NoteVisitEvents.userId, userId)));
  await ifTableExists('RecallEvents', () => db.delete(RecallEvents).where(eq(RecallEvents.userId, userId)));
  await ifTableExists('NoteFingerprints', () =>
    db.delete(NoteFingerprints).where(eq(NoteFingerprints.userId, userId)),
  );
  await ifTableExists('UserNodeStates', () => db.delete(UserNodeStates).where(eq(UserNodeStates.userId, userId)));
  await ifTableExists('ReviewEvents', () => db.delete(ReviewEvents).where(eq(ReviewEvents.userId, userId)));
  await ifTableExists('ReviewItems', () => db.delete(ReviewItems).where(eq(ReviewItems.userId, userId)));
  await ifTableExists('Challenges', () => db.delete(Challenges).where(eq(Challenges.userId, userId)));
  await deleteSearchEventsForUser(userId);

  // So the person's other devices drop their copies at the next sync instead of keeping them.
  await recordDeletedEntities(userId, 'note', notes.map((row) => row.id));
  await recordDeletedEntities(userId, 'studyThread', highlights.map((row) => row.id));
  await recordDeletedEntities(userId, 'thread', threads.map((row) => row.id));
}
