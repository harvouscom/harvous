/**
 * Loads what a `.leaf` download holds and hands it to the writer in `src/utils/leaf-format.ts`,
 * which owns the format and every rule about what fits in it.
 *
 * Unlike the other exports this one carries highlights made while reading. They hang off a verse
 * rather than a note, which the portable Markdown format has no place for and `.leaf` is built on.
 */
import {
  db,
  Notes,
  NoteTags,
  ReadingEvents,
  ScriptureMetadata,
  StudyThreadEntries,
  Tags,
  UserMetadata,
  and,
  asc,
  eq,
  ne,
} from '../db';
import { buildLeafDocument } from '../../src/utils/leaf-format';
import type { LeafSummary } from '../../src/utils/leaf-summary';
import { dwellCountsAsSubstantive, isDwellBucket } from '../../src/utils/dwell-buckets';
import { dedupeById } from './import-dedupe';
import { parseNoteSecondaryCollections } from './note-secondary-collections';
import { getLocalCalendarDateString } from './votd-local-date';

export async function generateUserLeafExport(
  userId: string,
  now: Date = new Date(),
): Promise<{ content: string; date: string; summary: LeafSummary }> {
  const [noteRows, tagRows, scriptureRows, highlightRows, readingRows, [account]] = await Promise.all([
    db
      .select({
        id: Notes.id,
        title: Notes.title,
        content: Notes.content,
        contentEncrypted: Notes.contentEncrypted,
        primaryCollection: Notes.primaryCollection,
        secondaryCollections: Notes.secondaryCollections,
        noteType: Notes.noteType,
        addedBy: Notes.addedBy,
        createdAt: Notes.createdAt,
      })
      .from(Notes)
      .where(eq(Notes.userId, userId))
      .orderBy(asc(Notes.createdAt)),
    db
      .select({ noteId: NoteTags.noteId, name: Tags.name })
      .from(NoteTags)
      .innerJoin(Tags, eq(NoteTags.tagId, Tags.id))
      .where(eq(Tags.userId, userId)),
    db
      .select({
        noteId: ScriptureMetadata.noteId,
        reference: ScriptureMetadata.reference,
        originalText: ScriptureMetadata.originalText,
      })
      .from(ScriptureMetadata)
      .innerJoin(Notes, eq(ScriptureMetadata.noteId, Notes.id))
      .where(and(eq(Notes.userId, userId), eq(Notes.noteType, 'scripture'))),
    db
      .select()
      .from(StudyThreadEntries)
      // Archived highlights are ones the reader took off the page.
      .where(
        and(
          eq(StudyThreadEntries.userId, userId),
          eq(StudyThreadEntries.isArchived, false),
          ne(StudyThreadEntries.entryKindRaw, 'reference'),
        ),
      )
      .orderBy(asc(StudyThreadEntries.createdAt)),
    db
      .select({
        book: ReadingEvents.book,
        chapter: ReadingEvents.chapter,
        translation: ReadingEvents.translation,
        dwellBucket: ReadingEvents.dwellBucket,
        createdAt: ReadingEvents.createdAt,
      })
      .from(ReadingEvents)
      .where(eq(ReadingEvents.userId, userId)),
    db
      .select({
        firstName: UserMetadata.firstName,
        lastName: UserMetadata.lastName,
        timezone: UserMetadata.timezone,
      })
      .from(UserMetadata)
      .where(eq(UserMetadata.userId, userId))
      .limit(1),
  ]);

  // A `.leaf` file has days and no times, so they have to be the reader's own days.
  const timezone = account?.timezone || 'UTC';
  const day = (value: Date | string): string => getLocalCalendarDateString(timezone, new Date(value));
  const date = day(now);

  const tagsByNote = new Map<string, string[]>();
  for (const tag of tagRows) {
    if (!tagsByNote.has(tag.noteId)) tagsByNote.set(tag.noteId, []);
    tagsByNote.get(tag.noteId)!.push(tag.name);
  }
  const scriptureByNote = new Map(scriptureRows.map((row) => [row.noteId, row]));

  const { content, summary } = buildLeafDocument({
    title: 'Harvous notes',
    author: [account?.firstName, account?.lastName].filter(Boolean).join(' '),
    date,
    notes: dedupeById(noteRows).map((note) => ({
      id: note.id,
      title: note.title,
      html: note.contentEncrypted ? '' : note.content || '',
      locked: Boolean(note.contentEncrypted),
      labels: [
        ...(note.primaryCollection ? [note.primaryCollection] : []),
        ...parseNoteSecondaryCollections(note.secondaryCollections),
        ...(tagsByNote.get(note.id) ?? []),
      ],
      date: note.createdAt ? day(note.createdAt) : null,
      scripture: scriptureByNote.get(note.id) ?? null,
      addedByHarvous: note.addedBy === 'harvous',
    })),
    highlights: highlightRows.map((row) => ({
      kind: row.entryKindRaw,
      parentNoteId: row.parentNoteId,
      accent: row.highlightAccentRaw,
      scriptureReference: row.scriptureReference,
      translation: row.scripturePassageTranslation,
      phrase: row.scriptureSpanKey ? row.scripturePassageExcerpt : null,
      anchorText: row.anchorTextSnapshot || row.sourceSnippet,
      annotation: row.miniNoteBody.trim() || row.notesBody.trim(),
      date: row.createdAt ? day(row.createdAt) : null,
    })),
    readings: readingRows
      // A glance is a wrong tap or a lookup, and `read` means the passage was read.
      .filter((row) => isDwellBucket(row.dwellBucket) && dwellCountsAsSubstantive(row.dwellBucket))
      .map((row) => ({
        book: row.book,
        chapter: row.chapter,
        translation: row.translation,
        date: day(row.createdAt),
      })),
  });

  return { content, date, summary };
}
