/**
 * The dates a class's lessons fall on.
 *
 * A group's planner holds dated weeks, and publishing a series turns each week
 * into a step of a study plan. The link between the two has always been stored
 * (`ChurchServicePublishedNotes`); this reads it back, so the plan can say which
 * Sunday a lesson is for.
 *
 * Two narrowings, both deliberate:
 *
 *   - Only weeks of the series that published *this* Thread. The same table
 *     also records material attached to a service, which is not a lesson date.
 *   - Only `gathering` rows planned by the Thread's own space. A channel's rows
 *     are publishing dates the church has not announced to anyone.
 *
 * Which lesson is *current* is not decided here: that depends on the viewer's
 * own day, so the client works it out (`spa/src/lib/class-lessons.ts`).
 */
import {
  db,
  ChurchSeries,
  ChurchServicePublishedNotes,
  ChurchServices,
  NoteThreads,
  SpaceNotes,
  Threads,
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
} from '../db';

/** Lesson date ('YYYY-MM-DD') by step note id. */
export type LessonDates = Record<string, string>;

export type PublishedLesson = { serviceId: string; threadId: string; noteId: string };

/** Lesson dates for each of these Threads. A Thread with none has no entry. */
export async function lessonDatesByThread(threadIds: string[]): Promise<Map<string, LessonDates>> {
  const byThread = new Map<string, LessonDates>();
  if (threadIds.length === 0) return byThread;

  const rows = await db
    .select({
      threadId: Threads.id,
      noteId: ChurchServicePublishedNotes.noteId,
      serviceDate: ChurchServices.serviceDate,
    })
    .from(Threads)
    .innerJoin(ChurchSeries, eq(ChurchSeries.publishedThreadId, Threads.id))
    .innerJoin(
      ChurchServices,
      and(eq(ChurchServices.seriesId, ChurchSeries.id), eq(ChurchServices.spaceId, Threads.spaceId)),
    )
    .innerJoin(ChurchServicePublishedNotes, eq(ChurchServicePublishedNotes.serviceId, ChurchServices.id))
    .innerJoin(
      NoteThreads,
      and(eq(NoteThreads.noteId, ChurchServicePublishedNotes.noteId), eq(NoteThreads.threadId, Threads.id)),
    )
    .where(
      and(
        inArray(Threads.id, threadIds),
        eq(ChurchServices.kind, 'gathering'),
        isNotNull(ChurchServices.serviceDate),
      ),
    );

  for (const row of rows) {
    if (!row.serviceDate) continue;
    const dates = byThread.get(row.threadId) ?? {};
    dates[row.noteId] = row.serviceDate;
    byThread.set(row.threadId, dates);
  }
  return byThread;
}

/** The lesson published for each of these weeks, when it is still in the room. */
export async function publishedLessonsByService(
  spaceId: string,
  serviceIds: string[],
): Promise<Map<string, PublishedLesson>> {
  if (serviceIds.length === 0) return new Map();
  const rows = await db
    .select({
      serviceId: ChurchServices.id,
      threadId: Threads.id,
      noteId: ChurchServicePublishedNotes.noteId,
    })
    .from(ChurchServices)
    .innerJoin(ChurchSeries, eq(ChurchSeries.id, ChurchServices.seriesId))
    .innerJoin(Threads, and(eq(Threads.id, ChurchSeries.publishedThreadId), eq(Threads.spaceId, spaceId)))
    .innerJoin(ChurchServicePublishedNotes, eq(ChurchServicePublishedNotes.serviceId, ChurchServices.id))
    .innerJoin(
      NoteThreads,
      and(eq(NoteThreads.noteId, ChurchServicePublishedNotes.noteId), eq(NoteThreads.threadId, Threads.id)),
    )
    .innerJoin(
      SpaceNotes,
      and(eq(SpaceNotes.noteId, ChurchServicePublishedNotes.noteId), eq(SpaceNotes.spaceId, spaceId)),
    )
    .where(
      and(
        inArray(ChurchServices.id, serviceIds),
        eq(ChurchServices.spaceId, spaceId),
        eq(Threads.mode, 'sequence'),
        isNull(SpaceNotes.removedAt),
      ),
    );
  return new Map(rows.map((row) => [row.serviceId, row]));
}
