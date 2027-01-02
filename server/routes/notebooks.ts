/** Your notebooks, as the Harvous 4 shelf reads them: the folders you made, a new name, and the finished ones. */
import { Hono } from 'hono';
import { handleAPIError } from '@/utils/error-handling';
import { rateLimit } from '@/utils/rate-limit';
import { db, Notes, Spaces, and, eq, ne, sql } from '../db';
import { getAuthenticatedAuth, requireAuth } from '../middleware/auth';
import { parseNoteSecondaryCollections, serializeNoteSecondaryCollections } from '../utils/note-secondary-collections';
import { ownFolders } from '../utils/own-folders';
import { renameFolderIn } from '../utils/rename-folder';
import { nowISO } from '../db/dates';
import {
  addPrototypeEmptyFolderLabel,
  folderLabelKeysEqual,
  isReservedPrototypeFolderLabel,
  parsePrototypeEmptyFolderLabels,
  removePrototypeEmptyFolderLabel,
  serializePrototypeEmptyFolderLabels,
} from '../utils/prototype-empty-folder-labels';
import { finishedInput, listFinished, setFinished } from '../utils/finished-notebooks';
import { NOT_ONBOARDING_NOTES_THREAD, NOT_ONBOARDING_SYSTEM_NOTES } from '../utils/purge-onboarding-content';

const route = new Hono();

const iso = (value: unknown) => (value ? new Date(value as string | Date).toISOString() : null);

route.get('/api/notebooks/folders', requireAuth, rateLimit('read'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    const [rows, spaces] = await Promise.all([
      db
        .select({
          id: Notes.id,
          title: Notes.title,
          /* Only to name a page that has no title, and never for a locked one. */
          start: sql<string | null>`case when coalesce(${Notes.title}, '') = '' and not ${Notes.contentEncrypted} then left(${Notes.content}, 240) end`,
          createdAt: Notes.createdAt,
          updatedAt: Notes.updatedAt,
          primaryCollection: Notes.primaryCollection,
          secondaryCollections: Notes.secondaryCollections,
          startedFrom: Notes.startedFromTemplateId,
          collectionPinned: Notes.collectionPinned,
          collectionUserOverride: Notes.collectionUserOverride,
        })
        .from(Notes)
        .where(
          and(
            eq(Notes.userId, userId),
            ne(Notes.noteType, 'scripture'),
            NOT_ONBOARDING_NOTES_THREAD,
            NOT_ONBOARDING_SYSTEM_NOTES,
          ),
        ),
      db
        .select({ labels: Spaces.prototypeEmptyFolderLabels })
        .from(Spaces)
        .where(and(eq(Spaces.userId, userId), eq(Spaces.type, 'personal'))),
    ]);

    const at = (row: (typeof rows)[number]) => iso(row.updatedAt ?? row.createdAt);
    const folders = ownFolders(
      rows.map((row) => ({
        id: row.id,
        primaryCollection: row.primaryCollection,
        secondaryCollections: parseNoteSecondaryCollections(row.secondaryCollections),
        chosen: row.collectionUserOverride || row.collectionPinned,
        at: at(row),
      })),
      spaces.flatMap((space) => parsePrototypeEmptyFolderLabels(space.labels)),
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return c.json(
      {
        folders: folders.map(({ noteIds, ...folder }) => ({
          ...folder,
          pages: noteIds.map((id) => {
            const row = byId.get(id)!;
            return { id, title: row.title, content: row.start, startedFrom: row.startedFrom, updatedAt: at(row) };
          }),
        })),
      },
      200,
      { 'Cache-Control': 'private, max-age=0, no-store' },
    );
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/notebooks/folders', action: 'get_own_folders' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/** Its pages keep their dates: a new name on the cover is not new writing. */
route.post('/api/notebooks/rename', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    const body = (await c.req.json().catch(() => ({}))) as { from?: unknown; to?: unknown };
    const from = typeof body.from === 'string' ? body.from.trim() : '';
    const to = typeof body.to === 'string' ? body.to.trim().slice(0, 60) : '';
    if (!from || !to) return c.json({ error: 'A name is required', code: 'BAD_REQUEST' }, 400);
    if (isReservedPrototypeFolderLabel(to)) return c.json({ error: 'That name is taken', code: 'NAME_TAKEN' }, 409);

    const outcome = await db.transaction(async (tx) => {
      const [home] = await tx
        .select({ id: Spaces.id, labels: Spaces.prototypeEmptyFolderLabels })
        .from(Spaces)
        .where(and(eq(Spaces.userId, userId), eq(Spaces.type, 'personal')))
        .limit(1)
        .for('update');
      if (!home) return 'missing' as const;
      const notes = await tx
        .select({ id: Notes.id, primaryCollection: Notes.primaryCollection, secondaryCollections: Notes.secondaryCollections })
        .from(Notes)
        .where(eq(Notes.userId, userId));
      const filed = notes.map((note) => ({ ...note, secondaryCollections: parseNoteSecondaryCollections(note.secondaryCollections) }));
      const labels = parsePrototypeEmptyFolderLabels(home.labels);
      const used = [...labels, ...filed.flatMap((n) => [n.primaryCollection ?? '', ...n.secondaryCollections])];
      if (!folderLabelKeysEqual(from, to) && used.some((name) => name && folderLabelKeysEqual(name, to))) return 'taken' as const;
      for (const note of filed) {
        const next = renameFolderIn(note, from, to);
        if (!next) continue;
        await tx
          .update(Notes)
          .set({
            primaryCollection: next.primaryCollection,
            secondaryCollections: serializeNoteSecondaryCollections(next.secondaryCollections),
          })
          .where(and(eq(Notes.id, note.id), eq(Notes.userId, userId)));
      }
      await tx
        .update(Spaces)
        .set({
          prototypeEmptyFolderLabels: serializePrototypeEmptyFolderLabels(
            addPrototypeEmptyFolderLabel(removePrototypeEmptyFolderLabel(labels, from), to),
          ),
          updatedAt: nowISO(),
        })
        .where(eq(Spaces.id, home.id));
      return 'done' as const;
    });
    if (outcome === 'taken') return c.json({ error: 'You already have one with that name', code: 'NAME_TAKEN' }, 409);
    if (outcome === 'missing') return c.json({ error: 'Not found', code: 'NOT_FOUND' }, 404);
    return c.json({ success: true, name: to });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/notebooks/rename', action: 'rename_notebook' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.get('/api/notebooks/finished', requireAuth, rateLimit('read'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    return c.json({ finished: await listFinished(userId) }, 200, { 'Cache-Control': 'private, max-age=0, no-store' });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/notebooks/finished', action: 'get_finished_notebooks' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/** A date finishes it, and null puts it back on the shelf. */
route.put('/api/notebooks/finished', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    const input = finishedInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: 'A notebook and a date are required', code: 'BAD_REQUEST' }, 400);
    await setFinished(userId, input.data);
    return c.json({ success: true });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/notebooks/finished', action: 'set_finished_notebook' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

export default route;
