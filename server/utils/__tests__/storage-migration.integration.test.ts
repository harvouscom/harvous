/**
 * The saved-address rewrite against a real Postgres. Same guard as the verse sticker test: runs
 * only with MOVE_TEST_DATABASE_URL pointing at a local, disposable database with the schema
 * pushed, and refuses any other host.
 */
import { describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.MOVE_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});

import { eq, sql } from 'drizzle-orm';
import { LEGACY_NOTE_ATTACHMENT_PREFIX, NOTE_ATTACHMENT_PREFIX } from '@/utils/note-attachment-url';
import { db } from '../../db/client';
import { Notes, NoteVersions } from '../../db/schema';
import { rewriteStoredAttachmentUrls } from '../storage-migration';

const run = LOCAL ? describe : describe.skip;
const RUN = Date.now().toString(36);
const html = (prefix: string) => `<p>it's</p><img src="${prefix}u/n/x.jpg"><img src="${prefix}u/n/y.jpg">`;

run('rewriteStoredAttachmentUrls', () => {
  it('moves the address in notes, versions and JSON, without touching when a note was edited', async () => {
    const noteId = `note_rewrite_${RUN}`;
    const edited = new Date('2026-01-02T03:04:05Z');
    const content = html(LEGACY_NOTE_ATTACHMENT_PREFIX);
    await db.insert(Notes).values({
      id: noteId, userId: `user_${RUN}`, title: 'T', content, threadId: 'thread_unorganized', createdAt: edited, updatedAt: edited,
    } as typeof Notes.$inferInsert);
    await db.insert(NoteVersions).values({
      id: `v_${RUN}`, noteId, version: 1, content, authorId: `user_${RUN}`, createdAt: edited,
    });
    await db.execute(sql`create table "RewriteJsonFixture" (payload jsonb)`);

    try {
      await db.execute(sql`insert into "RewriteJsonFixture" values (${JSON.stringify({ html: content, n: 1 })}::jsonb)`);
      const expected = [
        { table: 'NoteVersions', column: 'content', rows: 1 },
        { table: 'Notes', column: 'content', rows: 1 },
        { table: 'RewriteJsonFixture', column: 'payload', rows: 1 },
      ];
      const byTable = (a: { table: string }, b: { table: string }) => (a.table < b.table ? -1 : 1);

      expect((await rewriteStoredAttachmentUrls({ apply: false })).sort(byTable)).toEqual(expected);
      expect((await db.select().from(Notes).where(eq(Notes.id, noteId)))[0].content).toBe(content);

      expect((await rewriteStoredAttachmentUrls({ apply: true })).sort(byTable)).toEqual(expected);
      const [note] = await db.select().from(Notes).where(eq(Notes.id, noteId));
      expect(note.content).toBe(html(NOTE_ATTACHMENT_PREFIX));
      expect(note.updatedAt).toEqual(edited);
      const [version] = await db.select().from(NoteVersions).where(eq(NoteVersions.noteId, noteId));
      expect(version.content).toBe(note.content);
      const [json] = (await db.execute(sql`select payload from "RewriteJsonFixture"`)) as unknown as Array<{ payload: unknown }>;
      expect(json.payload).toEqual({ html: html(NOTE_ATTACHMENT_PREFIX), n: 1 });

      expect(await rewriteStoredAttachmentUrls({ apply: true })).toEqual([]);
    } finally {
      await db.execute(sql`drop table "RewriteJsonFixture"`);
      await db.delete(NoteVersions).where(eq(NoteVersions.noteId, noteId));
      await db.delete(Notes).where(eq(Notes.id, noteId));
    }
  });
});
