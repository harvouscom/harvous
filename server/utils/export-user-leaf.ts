/**
 * Loads what a `.leaf` download holds and hands it to the builder in `leaf-document.ts`,
 * which owns every rule about what goes in it.
 *
 * Unlike the other exports this one carries highlights made while reading. They hang off a verse
 * rather than a note, which the portable Markdown format has no place for and `.leaf` is built on.
 */
import {
  db,
  BibleVerses,
  Notes,
  NoteTags,
  NoteVersions,
  ReadingEvents,
  ScriptureMetadata,
  StudyThreadEntries,
  Tags,
  UserMetadata,
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  or,
} from '../db';
import { TRANSLATIONS } from '../../src/data/translations';
import type { LeafSummary } from '../../src/utils/leaf-summary';
import { dwellCountsAsSubstantive, isDwellBucket } from '../../src/utils/dwell-buckets';
import { dedupeById } from './import-dedupe';
import { buildLeafDocument, type LeafNoteInput, type LeafPassage } from './leaf-document';
import { getLeafEngine } from './leaf-engine';
import { parseNoteSecondaryCollections } from './note-secondary-collections';
import { getLocalCalendarDateString } from './votd-local-date';

const PASSAGES_PER_QUERY = 50;
/** Longer than any verse paste is likely to be, and it keeps a note on "Psalms 1-150" from loading them all. */
const MAX_CHAPTERS = 5;

/** The Bible text of each passage in every translation held, to tell pasted verses from the reader's words. */
async function loadBibleText(passages: LeafPassage[]): Promise<Map<string, string[][]>> {
  const wanted = passages.filter((passage) => passage.endChapter - passage.chapter < MAX_CHAPTERS);
  const chapters = new Map<string, { book: string; chapter: number }>();
  for (const { book, chapter, endChapter } of wanted) {
    for (let c = chapter; c <= endChapter; c++) chapters.set(`${book}|${c}`, { book, chapter: c });
  }

  const versesByChapter = new Map<string, Array<{ translationId: string; verse: number; text: string }>>();
  const all = [...chapters.values()];
  for (let i = 0; i < all.length; i += PASSAGES_PER_QUERY) {
    const rows = await db
      .select({
        translationId: BibleVerses.translationId,
        book: BibleVerses.book,
        chapter: BibleVerses.chapter,
        verse: BibleVerses.verse,
        text: BibleVerses.text,
      })
      .from(BibleVerses)
      .where(
        and(
          // Named so the lookup index, which leads with the translation, can be used.
          inArray(BibleVerses.translationId, Object.keys(TRANSLATIONS)),
          or(
            ...all
              .slice(i, i + PASSAGES_PER_QUERY)
              .map(({ book, chapter }) => and(eq(BibleVerses.book, book), eq(BibleVerses.chapter, chapter))),
          ),
        ),
      )
      .orderBy(asc(BibleVerses.verse));
    for (const row of rows) {
      const key = `${row.book}|${row.chapter}`;
      if (!versesByChapter.has(key)) versesByChapter.set(key, []);
      versesByChapter.get(key)!.push(row);
    }
  }

  const textByRef = new Map<string, string[][]>();
  for (const { ref, book, chapter, verse, endChapter, endVerse } of wanted) {
    const byTranslation = new Map<string, string[]>();
    for (let c = chapter; c <= endChapter; c++) {
      for (const row of versesByChapter.get(`${book}|${c}`) ?? []) {
        if (verse !== null && c === chapter && row.verse < verse) continue;
        if (endVerse !== null && c === endChapter && row.verse > endVerse) continue;
        if (!byTranslation.has(row.translationId)) byTranslation.set(row.translationId, []);
        byTranslation.get(row.translationId)!.push(row.text);
      }
    }
    textByRef.set(ref, [...byTranslation.values()]);
  }
  return textByRef;
}

/** Who wrote a note that reached this library from somewhere else. Null when it is the reader's own. */
function writtenBy(note: {
  userId: string;
  addedBy: string;
  noteType: string;
  copiedFromNoteId: string | null;
  copiedFromAuthorId: string | null;
  copiedFromAuthorDisplayName: string | null;
}): LeafNoteInput['writtenBy'] {
  // `harvous` is also on the scripture notes made behind a pill, whose only words are the Bible's.
  if (note.addedBy === 'harvous' && note.noteType !== 'scripture') return { harvous: true };
  const author = note.copiedFromAuthorId;
  if (
    author &&
    (author === 'harvous' ||
      author === process.env.HARVOUS_SYSTEM_USER_ID?.trim() ||
      // `discover-publish-plan` names a plan's steps this way whichever account it runs as.
      note.copiedFromNoteId?.startsWith('harvous-plan-'))
  ) {
    return { harvous: true };
  }
  if (author && author !== note.userId) return { name: note.copiedFromAuthorDisplayName ?? '' };
  return null;
}

export async function generateUserLeafExport(
  userId: string,
  now: Date = new Date(),
): Promise<{ content: string; date: string; summary: LeafSummary }> {
  const [noteRows, tagRows, scriptureRows, highlightRows, readingRows, editedCopies, [account]] = await Promise.all([
    db
      .select({
        id: Notes.id,
        userId: Notes.userId,
        title: Notes.title,
        content: Notes.content,
        contentEncrypted: Notes.contentEncrypted,
        primaryCollection: Notes.primaryCollection,
        secondaryCollections: Notes.secondaryCollections,
        collectionPinned: Notes.collectionPinned,
        collectionUserOverride: Notes.collectionUserOverride,
        copiedFromNoteId: Notes.copiedFromNoteId,
        copiedFromAuthorId: Notes.copiedFromAuthorId,
        copiedFromAuthorDisplayName: Notes.copiedFromAuthorDisplayName,
        noteType: Notes.noteType,
        addedBy: Notes.addedBy,
        createdAt: Notes.createdAt,
      })
      .from(Notes)
      .where(eq(Notes.userId, userId))
      .orderBy(asc(Notes.createdAt)),
    db
      .select({
        noteId: NoteTags.noteId,
        name: Tags.name,
        category: Tags.category,
        auto: NoteTags.isAutoGenerated,
      })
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
    // Copies the reader went on to change. `updatedAt` can't say: moving or tagging a note bumps it.
    db
      .selectDistinct({ noteId: NoteVersions.noteId })
      .from(NoteVersions)
      .innerJoin(Notes, eq(NoteVersions.noteId, Notes.id))
      .where(
        and(
          eq(Notes.userId, userId),
          isNotNull(Notes.copiedFromNoteId),
          gt(NoteVersions.version, 1),
          inArray(NoteVersions.source, ['save', 'restore']),
        ),
      ),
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

  const tagsByNote = new Map<string, LeafNoteInput['labels']>();
  for (const { noteId, name, auto, category } of tagRows) {
    if (!tagsByNote.has(noteId)) tagsByNote.set(noteId, []);
    tagsByNote.get(noteId)!.push({ name, auto, category });
  }
  const editedIds = new Set(editedCopies.map((row) => row.noteId));
  const scriptureByNote = new Map(scriptureRows.map((row) => [row.noteId, row]));

  const { content, summary } = await buildLeafDocument(await getLeafEngine(), {
    title: 'Harvous notes',
    author: [account?.firstName, account?.lastName].filter(Boolean).join(' '),
    date,
    notes: dedupeById(noteRows).map((note) => ({
      id: note.id,
      title: note.title,
      html: note.contentEncrypted ? '' : note.content || '',
      locked: Boolean(note.contentEncrypted),
      labels: [
        ...(note.primaryCollection
          ? [{
              name: note.primaryCollection,
              auto: !note.collectionUserOverride && !note.collectionPinned,
              category: null,
            }]
          : []),
        ...parseNoteSecondaryCollections(note.secondaryCollections).map((name) => ({ name, auto: false, category: null })),
        ...(tagsByNote.get(note.id) ?? []),
      ],
      date: note.createdAt ? day(note.createdAt) : null,
      createdAt: note.createdAt ? new Date(note.createdAt).getTime() : 0,
      editedSinceCreated: editedIds.has(note.id),
      writtenBy: writtenBy(note),
      copiedFrom: note.copiedFromNoteId,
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
  }, loadBibleText);

  return { content, date, summary };
}
