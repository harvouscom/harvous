/** GET /api/notebooks/folders: the folders you made, with the title and date of each page in them. */
import { Hono } from 'hono';
import { handleAPIError } from '@/utils/error-handling';
import { rateLimit } from '@/utils/rate-limit';
import { db, Notes, Spaces, and, eq, ne, sql } from '../db';
import { getAuthenticatedAuth, requireAuth } from '../middleware/auth';
import { parseNoteSecondaryCollections } from '../utils/note-secondary-collections';
import { ownFolders } from '../utils/own-folders';
import { parsePrototypeEmptyFolderLabels } from '../utils/prototype-empty-folder-labels';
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
            return { id, title: row.title, content: row.start, updatedAt: at(row) };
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

export default route;
