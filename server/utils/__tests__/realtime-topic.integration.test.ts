/**
 * Who may open a live-updates topic, against a real Postgres. Same guard as
 * storage-migration.integration.test.ts: only a local, disposable MOVE_TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.MOVE_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});

import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { Notes, SpaceMemberships, SpaceNotes } from '../../db/schema';
import { isRealtimeTopicAllowed } from '../realtime-topic';

const run = LOCAL ? describe : describe.skip;
const RUN = Date.now().toString(36);
const [AUTHOR, MEMBER, STRANGER] = ['author', 'member', 'stranger'].map((who) => `user_${who}_${RUN}`);
const SPACE = `space_rt_${RUN}`;
const NOTE = `note_rt_${RUN}`;

run('isRealtimeTopicAllowed', () => {
  const at = new Date();
  beforeAll(async () => {
    await db.insert(Notes).values({
      id: NOTE, userId: AUTHOR, title: 'T', content: '', threadId: 'thread_unorganized', createdAt: at, updatedAt: at,
    } as typeof Notes.$inferInsert);
    await db.insert(SpaceMemberships).values({
      id: `m_${RUN}`, spaceId: SPACE, userId: MEMBER, role: 'member', joinedAt: at, createdAt: at,
    } as typeof SpaceMemberships.$inferInsert);
    await db.insert(SpaceNotes).values({ id: `sn_${RUN}`, spaceId: SPACE, noteId: NOTE, addedBy: AUTHOR, addedAt: at });
  });
  afterAll(async () => {
    await db.delete(SpaceNotes).where(eq(SpaceNotes.spaceId, SPACE));
    await db.delete(SpaceMemberships).where(eq(SpaceMemberships.spaceId, SPACE));
    await db.delete(Notes).where(eq(Notes.id, NOTE));
  });

  const allowed = (topic: string) =>
    Promise.all([AUTHOR, MEMBER, STRANGER].map((userId) => isRealtimeTopicAllowed(userId, topic)));

  it('answers for each kind of topic', async () => {
    expect(await allowed(`sync-${MEMBER}`)).toEqual([false, true, false]);
    expect(await allowed(`space-${SPACE}`)).toEqual([false, true, false]);
    expect(await allowed(`note-${NOTE}`)).toEqual([true, true, false]);
    expect(await allowed(NOTE)).toEqual([false, false, false]);
    expect(await allowed('')).toEqual([false, false, false]);
  });

  it('closes a note to members once it leaves the space', async () => {
    await db.update(SpaceNotes).set({ removedAt: at }).where(eq(SpaceNotes.spaceId, SPACE));
    expect(await allowed(`note-${NOTE}`)).toEqual([true, false, false]);
  });
});
