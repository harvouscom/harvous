/**
 * Lesson dates and the lesson behind a week, against a real Postgres. Same guard as
 * realtime-topic.integration.test.ts: only a local, disposable MOVE_TEST_DATABASE_URL.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.MOVE_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});
const state = vi.hoisted(() => ({ userId: '' }));
vi.mock('../../middleware/auth', async (original) => ({
  ...(await original<typeof import('../../middleware/auth')>()),
  requireAuth: async (_c: unknown, next: () => Promise<void>) => next(),
  getAuthenticatedAuth: () => ({ userId: state.userId }),
}));

import { db, and, eq, ChurchSeries, ChurchServicePublishedNotes, ChurchServices, SpaceMemberships, SpaceNotes, Spaces, Threads } from '../../db';
import planRoutes from '../../routes/church-space-plan';
import threadRoutes from '../../routes/threads';
import { publishSeriesAsStudyPlan } from '../church-series-publish';
import { lessonDatesByThread, publishedLessonsByService } from '../class-lessons';
import { listGroupStudyThreadsForSpace } from '../shared-space-group-threads';

const run = LOCAL ? describe : describe.skip;
const RUN = Date.now().toString(36);
const [LEADER, MEMBER, SPACE, SERIES] = [`user_l_${RUN}`, `user_m_${RUN}`, `space_${RUN}`, `series_${RUN}`];
const WEEKS = ['2099-01-10', '2099-01-17', '2099-01-24'];
const svc = (i: number) => `svc_${RUN}_${i}`;

run('a class with a lesson a week', () => {
  const at = new Date();
  let threadId = '';
  let steps: string[] = [];

  beforeAll(async () => {
    await db.insert(Spaces).values({ id: SPACE, title: 'Class', userId: LEADER, type: 'shared', createdAt: at } as never);
    await db.insert(SpaceMemberships).values(
      [LEADER, MEMBER].map((userId) => ({
        id: `m_${userId}`, spaceId: SPACE, userId, role: userId === LEADER ? 'leader' : 'member', joinedAt: at, createdAt: at,
      })) as never,
    );
    await db.insert(ChurchSeries).values({ id: SERIES, spaceId: SPACE, title: 'Foundations', createdBy: LEADER, createdAt: at });
    await db.insert(ChurchServices).values(
      WEEKS.map((serviceDate, i) => ({
        id: svc(i), spaceId: SPACE, seriesId: SERIES, serviceDate, title: `Lesson ${i + 1}`, createdBy: LEADER, createdAt: at,
      })),
    );
    const published = await publishSeriesAsStudyPlan({
      series: { id: SERIES, title: 'Foundations', color: null, publishedThreadId: null }, spaceId: SPACE, actorId: LEADER,
    });
    threadId = published.threadId;
    const lessons = await publishedLessonsByService(SPACE, WEEKS.map((_, i) => svc(i)));
    steps = WEEKS.map((_, i) => lessons.get(svc(i))!.noteId);
  });

  it('gives a member every lesson with its day, and no one else’s progress', async () => {
    state.userId = MEMBER;
    const body = await (await threadRoutes.request(`/api/threads/${threadId}/notes`)).json();
    expect(body.lessonDates).toEqual(Object.fromEntries(steps.map((id, i) => [id, WEEKS[i]])));
    expect(body.pulse).toBeNull();
  });

  it('carries the order and dates on the list of Threads', async () => {
    const [thread] = await listGroupStudyThreadsForSpace(SPACE, MEMBER);
    expect(thread.lessons?.orderedNoteIds).toEqual(steps);
    expect(thread.lessons?.dates[steps[2]]).toBe(WEEKS[2]);
  });

  it('points Coming up at the lesson', async () => {
    state.userId = MEMBER;
    const body = await (await planRoutes.request(`/api/church/spaces/${SPACE}/coming-up`)).json();
    expect(body.services[0].lesson).toEqual({ threadId, noteId: steps[0] });
  });

  it('follows a date the leader moves', async () => {
    await db.update(ChurchServices).set({ serviceDate: '2099-01-31' }).where(eq(ChurchServices.id, svc(2)));
    expect((await lessonDatesByThread([threadId])).get(threadId)?.[steps[2]]).toBe('2099-01-31');
  });

  it('ignores material attached to a week outside this series', async () => {
    await db.insert(ChurchServices).values({
      id: `other_${RUN}`, spaceId: SPACE, serviceDate: '2099-05-01', title: 'Other', createdBy: LEADER, createdAt: at,
    });
    await db.insert(ChurchServicePublishedNotes).values({
      id: `pub_${RUN}`, serviceId: `other_${RUN}`, noteId: steps[0], publishedByUserId: LEADER, createdAt: at,
    });
    expect((await lessonDatesByThread([threadId])).get(threadId)?.[steps[0]]).toBe(WEEKS[0]);
  });

  it('drops a lesson removed from the room, and has no dates for a plan that was never dated', async () => {
    await db.update(SpaceNotes).set({ removedAt: at }).where(and(eq(SpaceNotes.spaceId, SPACE), eq(SpaceNotes.noteId, steps[1])));
    expect((await publishedLessonsByService(SPACE, [svc(1)])).size).toBe(0);

    const plain = `thread_plain_${RUN}`;
    await db.insert(Threads).values({ id: plain, title: 'Plain', spaceId: SPACE, userId: LEADER, mode: 'sequence', createdAt: at } as never);
    expect((await lessonDatesByThread([plain])).size).toBe(0);
  });
});
