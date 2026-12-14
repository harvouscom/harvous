/**
 * The database half of Review: turning stored rows into questions, and answers back into rows.
 *
 * The route file above this is HTTP plumbing; everything that needs to know what a review item
 * *means* lives here, so the same logic serves the inbox, the session, and (later) native
 * calling the same endpoints. The scheduling arithmetic and the prompt wording are one layer
 * further out again, in `src/utils/review-scheduling.ts` and `src/utils/review-prompts.ts`,
 * because neither needs a database and both need to be exercised by tests that do not have one.
 */

import {
  DEFAULT_SAMPLE_EXERCISE,
  availableSampleExercises,
  buildSampleExercise,
  gradeSampleAnswer,
  pickSampleReference,
  sampleSeed,
  type ReviewSampleExercise,
  type ReviewSampleSpec,
  type SampleAnswer,
  type SampleExercise,
  type SampleMaterial,
  type SampleSource,
} from '@/utils/review-sample';
import { DEFAULT_REVIEW_TRANSLATION, askedTranslation } from '@/utils/review-translation';
import {
  db,
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  or,
  Notes,
  NoteConnections,
  NoteScriptureReferences,
  ScriptureMetadata,
  ReadingEvents,
  ReviewEvents,
  ReviewItems,
  StudyThreadEntries,
  UserNodeStates,
  sql,
  first,
  ScriptureTopics,
  BiblePeople,
  BiblePlaces,
  UserMetadata,
  isNull,
  like,
} from '../db';
import { generateTimestampId } from '@/utils/ids';
import {
  type ReviewEventAction,
  type ReviewItemKind,
  type ReviewItemOrigin,
  type ReviewItemStatus,
  type ReviewOutcome,
  type RecallState,
  isReviewAskableKind,
  REVIEW_OUTCOMES,
} from '@/utils/review-item-kinds';
import { composeSitting, sessionGroupKeyFor, todaySitting } from '@/utils/review-session-order';
import { isReviewTableMissing } from './pg-undefined-relation';
import {
  REVIEW_LEECH_LAPSES,
  deferReview,
  firstDueAt,
  firstDueAtFor,
  ladderStepAfterOutcome,
  nextReviewAfter,
  reviewHasStalled,
  shouldEaseRung,
  stepBackRung,
} from '@/utils/review-scheduling';
import {
  type ChapterMaterial,
  chapterRungFor,
  fillReviewPrompt,
  pickPromptKey,
  reviewPromptFor,
  reviewSeed,
  reviewTaskFor,
  type ReviewPromptKey,
  verseRungFor,
  type VerseMaterial,
} from '@/utils/review-prompts';
import { splitChapterHtmlIntoVerses, verseHtml, versesHtml, type ChapterVerse } from '@/utils/chapter-text';
import {
  CHAPTER_CUE_WORDS,
  WELL_KNOWN_CHAPTERS,
  askablePeople,
  askablePlaces,
  buildChapterFinish,
  buildChapterMarked,
  chapterMarkedDraw,
  buildChapterOrder,
  buildChapterPerson,
  buildChapterPlace,
  buildChapterVerse,
  chapterCueCandidates,
  chapterCueFor,
  chapterFinishCandidates,
  chapterEngagedCueCount,
  gradeChapterMarked,
  gradeChapterVerse,
  type ChapterFinishExercise,
  type ChapterOrderExercise,
  type ChapterVerseExercise,
} from '@/utils/chapter-ladder-exercises';
import {
  RECALL_MIN_SHARE,
  buildVerseBefore,
  buildVerseBook,
  buildVerseInitials,
  buildVerseKeywords,
  buildVerseRecall,
  markVerseInitials,
  markVerseInitialsParts,
  buildVerseLocate,
  buildVerseMarked,
  verseMarkedFitsVerse,
  buildVerseNext,
  buildVerseRecognize,
  buildVerseSequence,
  contentWords,
  gradeVerseBefore,
  gradeVerseLocate,
  gradeVerseMarked,
  gradeVerseNext,
  markVerseKeywords,
  markVerseRecall,
  markVerseSequence,
  readerSpanFragment,
  verseLocateStem,
  type VerseNextExercise,
} from '@/utils/verse-ladder-exercises';
import {
  buildVerseAltered,
  gradeVerseAltered,
  type VerseAlteredExercise,
} from '@/utils/verse-altered';
import {
  buildClozeBank,
  buildVerseCloze,
  clozeSegments,
  hashSeed,
  markVerseRebuild,
  seededIndex,
  verseCue,
} from '@/utils/verse-cloze';
import {
  reviewTierFor,
  reviewTierInput,
  verseClozeSpec,
  verseInitialsShare,
  verseKeywordsCount,
  verseRecallMode,
  verseSequenceMaxPhrases,
  type ReviewTier,
} from '@/utils/review-difficulty';
import { stripServerAutoUntitledNoteTitleForDisplay } from '@/utils/server-auto-untitled-note-display';
import { stripHtmlForListPreview } from '@/utils/html-stripper';
import { formatVerseAddress, lastVerseOf, neighbourVerseAddresses, nextVerseAddress } from '@/utils/verse-adjacency';
import { partitionByBook } from '@/utils/scripture-book';
import { normalizeScriptureReference } from '@/utils/scripture-detector';
import {
  CROSSREF_MIN_VOTES,
  VERSE_THEME_MIN_RELEVANCE,
  buildVerseCrossref,
  buildVersePerson,
  buildVersePlace,
  buildVerseTheme,
} from '@/utils/verse-knowledge-exercises';
import { getKnowledgeForChapter, getKnowledgeForReference } from './scripture-knowledge';
import { normalizePlaceName } from '@/utils/bible-place-name';
import { curatedTopicLabelForDisplay } from '@/utils/prototype-home-trends';
import { gradeChoiceExercise } from '@/utils/choice-exercise';
import { churchFraming, reviewFraming, type ReviewFramingSpec } from '@/utils/review-framing';
import {
  buildChurchChoice,
  buildChurchMatch,
  buildChurchOrder,
  churchExerciseTruth,
  gradeChurchChoice,
  markChurchMatch,
  markChurchOrder,
  parseChurchMatchAnswer,
} from '@/utils/church-exercise';
import {
  capChurchShare,
  countChurchAnswer,
  reviewScopeSql,
  type ReviewScope,
} from './church-review-delivery';
import {
  churchQuestionIsAskable,
  loadChurchExerciseDefinitions,
  type ChurchExerciseDefinition,
} from './church-review-definitions';
import { rungIdentityIsTheAnswer } from '@/utils/review-row-subtitle';
import { VERSE_NODE_CAP, nodeKey as studyNodeKey, referenceCoversVerse } from '@/utils/study-bible-nodes';
import { fetchVerseText } from './fetch-verse-text';
import { getUserDefaultTranslation } from './votd-user-translation';
import { recordNoteRecallEngaged } from './note-recall-state';
import { countableUserNotesWhere } from './purge-onboarding-content';
import { CHILD_ACCOUNT_ID_PREFIX } from '../family/identity';

/**
 * Which of the reader's own notes review may draw on. Every caller already limits to
 * `Notes.userId = userId`; the child-account exclusion inside `countableUserNotesWhere` is there to
 * keep children out of adult pools and analytics, so a child reviewing their own notebook (the
 * child Look back) is the one reader it must not hide notes from.
 */
function ownNotesWhere(userId: string) {
  return isChildReader(userId) ? undefined : countableUserNotesWhere();
}

/** A child's Look back: the same engine, with the two typing-only asks taken out (see below). */
function isChildReader(userId: string) {
  return userId.startsWith(CHILD_ACCOUNT_ID_PREFIX);
}
import {
  chapterTouch,
  noteTouch,
  touchNodes,
  verseTouches,
  type NodeTouch,
} from './study-bible-layer';
import {
  chapterKeyPartsFromReference,
  chapterReferenceLabel,
  nodeKey,
  verseNodesForReference,
  verseReferenceLabel,
} from '@/utils/study-bible-nodes';
import {
  buildNoteChoice,
  buildNoteTakeaway,
  labelNamesWhat,
  gradeNoteChoice,
  noteChoiceBuildable,
  resolveNoteRung,
  type NoteChoiceInput,
  type NoteMaterial,
} from '@/utils/note-ladder-exercises';
import type { ChoiceExercise } from '@/utils/choice-exercise';
import { reviewExerciseFamily } from '@/utils/review-exercise-families';
import {
  parseReviewExerciseSettings,
  rungPreferencesFor,
  type RungPreferences,
} from '@/utils/review-exercise-settings';
import {
  dislikedRungsBySubject,
  mergeRungPreferences,
  noteDislikeSubjectKey,
  passageDislikeSubjectKey,
  reviewDislikeWindowStart,
  withSubjectDislikes,
  type ReviewDislikeRow,
  type ReviewDislikeSubjectRow,
} from '@/utils/review-exercise-feedback';
import type { VerseKey } from './scripture-knowledge';
import { REVIEWED_SOURCE } from '@/utils/study-bible-source-copy';
import { READING_DWELL_BUCKETS, readingDwellCountsAsRead } from '@/utils/reading-event-kinds';

/** The highlight a question came from, and what the reader wrote on it. */
export interface ReviewItemAnnotation {
  quote: string | null;
  thought: string | null;
  /** The highlight's own id, so the result card can add a line to what was written. */
  entryId: string;
  field: 'miniNoteBody' | 'notesBody';
  /** The thought as stored. Appended to, never rewritten. */
  thoughtHtml: string;
}

export interface ReviewItemRow {
  id: string;
  userId: string;
  kind: string;
  sourceKey: string;
  noteId: string | null;
  secondaryNoteId: string | null;
  studyThreadEntryId: string | null;
  scriptureReference: string | null;
  translation: string | null;
  status: string;
  recallState: string;
  intervalDays: number;
  dueAt: Date;
  lastReviewedAt: Date | null;
  lastOutcome: string | null;
  successStreak: number;
  reviewCount: number;
  ladderStep: number;
  /** Absent on a row read before the column was applied; treat as 0. */
  lapseCount?: number;
  lastRungKey?: string | null;
  origin: string;
  challengeId: string | null;
  /** A church's exercise this row is the reader's copy of — see `ReviewItems.churchExerciseId`. */
  churchExerciseId?: string | null;
  churchExerciseVersion?: number | null;
  sourceLabel: string | null;
  sourceAt: Date | null;
  createdAt: Date;
  updatedAt: Date | null;
}

/** What a surface needs to render one item without fetching the note behind it. */
export interface ReviewItemView {
  id: string;
  kind: ReviewItemKind;
  prompt: string;
  /**
   * The instruction with the subject removed, for the row's meta line.
   *
   * The row leads with what is being reviewed and puts the doing underneath; the dock, where the
   * card stands alone, keeps the full `prompt`. Additive rather than a replacement so every
   * existing consumer of `prompt` keeps working.
   */
  task: string;
  /**
   * Which kind of exercise this is, in one word and one glyph.
   *
   * Resolved here rather than on the client: the rung a step wears depends on the item's seed
   * and on material only the server holds, so a client deriving it from `promptKey` alone would
   * be right until the day it was not. See `verseRungFor`.
   */
  exercise: { id: string; label: string; icon: string; typed: boolean };
  /**
   * One line saying why this is here or what it connects to, or null. A template and its
   * arguments rather than text, because the month in it belongs in the reader's zone — the
   * client renders it with `fillFraming`.
   */
  framing: ReviewFramingSpec | null;
  promptKey: string;
  recallState: RecallState;
  status: ReviewItemStatus;
  origin: ReviewItemOrigin;
  dueAt: string;
  reviewCount: number;
  ladderStep: number;
  /** Titles for the row's meta line; never the note body, which is the point of the reveal. */
  noteTitle: string | null;
  secondaryNoteTitle: string | null;
  /**
   * The shortest thing that says *which* note this is — title, else the first passage it
   * cites. Null when the note has neither, and `noteWrittenAt` is the last resort.
   *
   * Never a snippet of the body. A preview of what you wrote partly answers the question
   * being asked, which is the one thing a review row must not do.
   */
  noteLabel: string | null;
  /**
   * The note's own opening words — the row's context line, the way a verse row carries its cue.
   * Present whether or not the note has a title, because a title names it and this shows it.
   */
  noteContext: string | null;
  /** When the note was written, for a reader to place a note that has no name of its own. */
  noteWrittenAt: string | null;
  scriptureReference: string | null;
  noteId: string | null;
  challengeId: string | null;
  /** Why this row is here, in the reader's words. Null on items they added themselves. */
  sourceLabel: string | null;
  sourceAt: string | null;
  /**
   * The stem, when the row cannot name the subject. A quoted line from the note, or a
   * fragment of the verse. Null on every other rung — the title already says which thing it is.
   */
  cue: string | null;
  /**
   * The wording this question is asked in — the item's own, or the account's default.
   *
   * Resolved here rather than on the client, for the reason `exercise` above gives about the
   * family: a client deriving it would be right until the day it was not. The profile carries
   * `defaultTranslation`, so the temptation to re-derive it in the dock is live, and it would be
   * wrong for every item that carries a wording of its own.
   *
   * The chip in the dock read `item.translation ?? 'NET'` on a view that never carried the field,
   * so it rendered NET for every item including ones stored as something else. Never optional
   * again: a question always has a wording.
   */
  translation: string;
}

/**
 * The same queue, without building a question for any of it.
 *
 * Home reads the active list on every load and renders none of it: the suggestion handoff wants
 * `kind` and `scriptureReference` so a passage already in Review is not also offered as a nudge,
 * and the Review section wants counts — how many are due, how many are coming back. The rows a
 * reader actually sees when the section is closed come from `/api/review/inbox`, which is a
 * different request capped at three.
 *
 * So the full build was assembling eighteen questions — cue text, cross-reference openings,
 * curated knowledge, a database round trip apiece — to render at most two, on the critical path
 * of Home's first paint. Measured at 3.4s against 750ms for this.
 *
 * Membership is identical to {@link buildReviewItemViews}: same askable-kind rule, same
 * unaskable-note drop, via the same `noteRungFor`. A count from one and a list from the other is
 * how a "12 more" fold opens onto eleven rows.
 */
export interface ReviewItemSummary {
  id: string;
  kind: ReviewItemKind;
  status: ReviewItemStatus;
  recallState: RecallState;
  dueAt: string;
  scriptureReference: string | null;
  noteId: string | null;
}

/**
 * How much stored body to fetch for one line of context. The same `left()` cap the note list
 * uses, trimmed hard: this becomes ~64 characters on screen.
 */
const REVIEW_EXCERPT_SOURCE_CHARS = 600;
/**
 * Enough to recognise your own note, not enough to read it.
 *
 * The meta line shares its width with the reason ("· You wrote this"), so a longer excerpt
 * buys nothing: it only pushes the reason out of view. Recognition happens in the first few
 * words anyway — these are the reader's own sentences.
 */
const REVIEW_EXCERPT_CHARS = 48;

/**
 * A note's opening line, as the note lists already render it.
 *
 * This was deliberately withheld at first, on the reasoning that previewing what someone wrote
 * partly answers the question being asked. That was wrong twice over. A row the reader cannot
 * identify is useless, and uselessness is a worse failure than a partial cue — Review is a
 * prompt to return to your study, not an exam: outcomes are self-reported, nothing is graded,
 * and the strategy doc is explicit that reading a note you could not remember is a perfectly
 * good outcome. It was also inconsistent, since a *titled* note has always shown its title,
 * which is the reader's own summary of the very same content.
 */
function noteExcerpt(html: string | null | undefined): string | null {
  if (!html) return null;
  const preview = stripHtmlForListPreview(html, REVIEW_EXCERPT_CHARS).trim();
  /*
   * Trailing punctuation is trimmed here, at the source, so the excerpt is one string
   * everywhere. The prompt joins it to a question with an em dash and cannot carry the stop;
   * if the label kept it, the row's "does the question already name this?" check would fail
   * on the punctuation alone and print the excerpt twice, once in each line.
   */
  const trimmed = preview.replace(/[.,;:—–-]+$/, '').trim();
  return trimmed || null;
}

function displayTitle(title: string | null | undefined): string | null {
  const cleaned = stripServerAutoUntitledNoteTitleForDisplay((title ?? '').trim());
  return cleaned || null;
}

/**
 * Every label in this account that names *what* a note is, and the label for each pool member.
 *
 * The wrong answers for "pick a note you linked": notes the reader can tell apart by name. A
 * note labelled "Written 10 Jul" is barred — no one can say which day's note they linked.
 */
async function loadNoteLabelPool(
  userId: string,
): Promise<{ distinguishing: string[]; byId: Map<string, string>; bookByLabel: Map<string, string> }> {
  return memoisedMaterial(`${userId}:note-label-pool`, () => loadNoteLabelPoolUncached(userId));
}

async function loadNoteLabelPoolUncached(
  userId: string,
): Promise<{ distinguishing: string[]; byId: Map<string, string>; bookByLabel: Map<string, string> }> {
  const rows = await db
    .select({ id: Notes.id, title: Notes.title, createdAt: Notes.createdAt })
    .from(Notes)
    .where(and(eq(Notes.userId, userId), ne(Notes.noteType, 'scripture'), ownNotesWhere(userId)))
    .orderBy(desc(Notes.updatedAt))
    .limit(NOTE_OPTION_POOL_LIMIT);

  // `loadTitles` already resolves title, then excerpt, then cited passage — the same ladder the
  // option label wants, minus the excerpt, which reads as a line of prose rather than a name.
  const resolved = await loadTitles(
    userId,
    rows.map((row) => row.id),
  );

  const distinguishing: string[] = [];
  const byId = new Map<string, string>();
  const bookByLabel = new Map<string, string>();
  const seen = new Set<string>();
  for (const row of rows) {
    const passage = resolved.get(row.id)?.passage ?? null;
    const { label, distinguishing: names } = noteOptionLabel({
      id: row.id,
      title: row.title,
      createdAt: row.createdAt,
      passage,
    });
    byId.set(row.id, label);
    if (passage) bookByLabel.set(label.toLowerCase(), passage);
    if (!names) continue;
    const key = label.toLowerCase();
    // Two rows reading the same is one option, not two.
    if (seen.has(key)) continue;
    seen.add(key);
    distinguishing.push(label);
  }
  return { distinguishing, byId, bookByLabel };
}

/**
 * Everything each note question is built from — the right answers and the pool of wrong ones —
 * for a batch of notes.
 *
 * **The one loader behind both the probe and the builder.** `loadNoteMaterial` turns these into
 * can/cannot flags through `noteChoiceBuildable`; `buildNoteExercise` builds the question from
 * the same inputs with a seed. They used to be two readings of the same note — a cheap probe that
 * measured raw HTML length and counted rivals, and a builder that actually tried — and whenever
 * they disagreed the reader got the prompt of a question over an empty card. Now there is nothing
 * to disagree about.
 *
 * `shown` is whatever the card calls the note — title, else opening line, else cited passage,
 * exactly as the item view's `noteLabel` — because an option that repeats it is the answer.
 */
interface NoteChoiceSet {
  passage: Omit<NoteChoiceInput, 'seed'>;
  connect: Omit<NoteChoiceInput, 'seed'>;
  /** The Takeaway question's cue, or null when it cannot be asked — `buildNoteTakeaway`'s verdict. */
  takeaway: { cue: string | null };
}

/**
 * How much of a note's stored body to read to count its words for the Takeaway floor. The floor
 * is twenty-five words; this is generous for that, and still a prefix rather than the whole body.
 */
const TAKEAWAY_BODY_SOURCE_CHARS = 4000;

async function loadNoteChoiceSets(
  userId: string,
  noteIds: readonly string[],
): Promise<Map<string, NoteChoiceSet>> {
  const unique = [...new Set(noteIds.filter(Boolean))];
  if (!unique.length) return new Map();
  // Memoised like the material built from it: the builder and the probe ask for the same notes.
  return memoisedMaterial(`${userId}:note-sets:${[...unique].sort().join(',')}`, () =>
    loadNoteChoiceSetsUncached(userId, unique),
  );
}

async function loadNoteChoiceSetsUncached(
  userId: string,
  unique: string[],
): Promise<Map<string, NoteChoiceSet>> {
  const out = new Map<string, NoteChoiceSet>();

  const [owned, titles, passages, links, labelPool, verseReferences] = await Promise.all([
    db
      .select({
        id: Notes.id,
        linkedFrom: Notes.linkedFromNoteId,
        // For the Takeaway floor: how much is written, and whether it is locked. A locked body is
        // ciphertext, so it is never counted — the lock alone decides.
        bodyPrefix: sql<string>`left(${Notes.content}, ${TAKEAWAY_BODY_SOURCE_CHARS})`,
        locked: Notes.contentEncrypted,
      })
      .from(Notes)
      .where(and(eq(Notes.userId, userId), inArray(Notes.id, unique))),
    loadTitles(userId, unique),
    loadNotePassagesBatch(unique),
    loadNoteNeighbourIds(userId, unique),
    loadNoteLabelPool(userId),
    listUserVerseReferences(userId, ''),
  ]);

  // The notes on the other end of every link, named the way the label pool names them.
  const neighbourIds = [...new Set([...links.values()].flatMap((ids) => [...ids]))];
  const neighbourLabels = await loadNoteSubjectLabels(userId, neighbourIds);

  for (const row of owned) {
    const title = titles.get(row.id);
    const shown = title ? title.title ?? title.excerpt ?? title.passage ?? null : null;

    // Which passage: every passage the note cites is right; the reader's other passages are not.
    const cited = (passages.get(row.id) ?? []).map((p) => verseReferenceLabel(p));
    const byBook = partitionByBook(cited, verseReferences);

    /*
     * What you linked: every note on the other end of a link is right. Only neighbours with a
     * name that says *what* they are — "Written 10 Jul" among the options is a question no one
     * can answer — and the pool is the reader's other nameable notes, nearest book first.
     */
    const ownLabel = labelPool.byId.get(row.id)?.toLowerCase() ?? null;
    const neighbours = [...(links.get(row.id) ?? [])]
      .map((id) => neighbourLabels.get(id))
      .filter((label): label is { label: string; distinguishing: boolean } => Boolean(label?.distinguishing))
      .map((label) => label.label);
    const neighbourSet = new Set(neighbours.map((label) => label.toLowerCase()));
    const others = labelPool.distinguishing.filter(
      (label) => label.toLowerCase() !== ownLabel && !neighbourSet.has(label.toLowerCase()),
    );
    const noteBooks = partitionByBook(
      cited,
      others.map((label) => labelPool.bookByLabel.get(label.toLowerCase()) ?? label),
    );
    const labelFor = (value: string): string | undefined =>
      others.find((label) => label === value || (labelPool.bookByLabel.get(label.toLowerCase()) ?? '') === value);
    const closeNotes = noteBooks.close.map(labelFor).filter((label): label is string => Boolean(label));
    const restNotes = noteBooks.rest.map(labelFor).filter((label): label is string => Boolean(label));

    // What you took from it: no options, only a name to ask it by — the probe is the builder.
    const takeaway = buildNoteTakeaway({
      title: title?.title ?? null,
      citedPassages: cited,
      bodyWordCount: row.locked ? 0 : stripHtml(row.bodyPrefix ?? '').split(/\s+/).filter(Boolean).length,
      locked: Boolean(row.locked),
    });

    out.set(row.id, {
      passage: {
        acceptable: cited,
        poolLabels: byBook.close.length ? byBook.close : verseReferences,
        fallbackLabels: byBook.close.length ? byBook.rest : undefined,
        shown,
      },
      connect: {
        acceptable: neighbours,
        poolLabels: closeNotes.length ? closeNotes : others,
        fallbackLabels: closeNotes.length ? restNotes : undefined,
        shown,
      },
      takeaway: { cue: takeaway?.cue ?? null },
    });
  }
  return out;
}

/**
 * The passages each note cites, by either join — what `getNotePassages` sees, for a batch.
 *
 * A pill points at a canonical scripture child note, but a note can also carry its own metadata
 * row; reading only one of the two silently drops the question for every note of the other kind.
 */
async function loadNotePassagesBatch(noteIds: readonly string[]): Promise<Map<string, VerseKey[]>> {
  const out = new Map<string, VerseKey[]>();
  if (!noteIds.length) return out;
  const linked = await db
    .select({ noteId: NoteScriptureReferences.noteId, sid: NoteScriptureReferences.scriptureNoteId })
    .from(NoteScriptureReferences)
    .where(inArray(NoteScriptureReferences.noteId, [...noteIds]));
  const ownersOf = new Map<string, string[]>();
  for (const id of noteIds) ownersOf.set(id, [id]);
  for (const link of linked) {
    const owners = ownersOf.get(link.sid);
    if (owners) owners.push(link.noteId);
    else ownersOf.set(link.sid, [link.noteId]);
  }
  const rows = await db
    .select({
      noteId: ScriptureMetadata.noteId,
      book: ScriptureMetadata.book,
      chapter: ScriptureMetadata.chapter,
      verse: ScriptureMetadata.verse,
    })
    .from(ScriptureMetadata)
    .where(inArray(ScriptureMetadata.noteId, [...ownersOf.keys()]));
  const seen = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const owner of ownersOf.get(row.noteId) ?? []) {
      const key = `${row.book}|${row.chapter}|${row.verse}`;
      let keys = seen.get(owner);
      if (!keys) {
        keys = new Set();
        seen.set(owner, keys);
      }
      if (keys.has(key)) continue;
      keys.add(key);
      const list = out.get(owner);
      const at = { book: row.book, chapter: row.chapter, verse: row.verse };
      if (list) list.push(at);
      else out.set(owner, [at]);
    }
  }
  return out;
}

/**
 * The notes each note is connected to, both ways: a link the reader drew (`NoteConnections`), and
 * a note made from a highlight in another (`linkedFromNoteId`) — the second is as deliberate a
 * connection as the first, and was never asked about.
 */
async function loadNoteNeighbourIds(
  userId: string,
  noteIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!noteIds.length) return out;
  const ids = [...noteIds];
  const [edges, parents, children] = await Promise.all([
    db
      .select({ from: NoteConnections.fromNoteId, to: NoteConnections.toNoteId })
      .from(NoteConnections)
      .where(
        and(
          eq(NoteConnections.userId, userId),
          or(inArray(NoteConnections.fromNoteId, ids), inArray(NoteConnections.toNoteId, ids)),
        ),
      ),
    db
      .select({ id: Notes.id, other: Notes.linkedFromNoteId })
      .from(Notes)
      .where(and(eq(Notes.userId, userId), inArray(Notes.id, ids), isNotNull(Notes.linkedFromNoteId))),
    db
      .select({ id: Notes.linkedFromNoteId, other: Notes.id })
      .from(Notes)
      .where(and(eq(Notes.userId, userId), inArray(Notes.linkedFromNoteId, ids), ownNotesWhere(userId))),
  ]);
  const wanted = new Set(ids);
  const add = (a: string | null, b: string | null) => {
    if (!a || !b || a === b || !wanted.has(a)) return;
    let set = out.get(a);
    if (!set) {
      set = new Set();
      out.set(a, set);
    }
    set.add(b);
  };
  for (const edge of edges) {
    add(edge.from, edge.to);
    add(edge.to, edge.from);
  }
  for (const row of [...parents, ...children]) add(row.id, row.other);
  return out;
}

/**
 * What each note can actually be asked, decided by the same inputs the questions are built from.
 *
 * Memoised on the same short TTL the verse and chapter material use. Composing a session loads
 * this more than once over overlapping notes — `filterAskableReviewRows` decides which rows can
 * be asked anything at all, `buildReviewItemViews` resolves each one's rung, and the reveal and
 * grader each load one note — so the per-user pools behind it are memoised on their own, and a
 * different batch reuses them rather than paying for them again.
 */
async function loadNoteMaterial(
  userId: string,
  noteIds: readonly string[],
): Promise<Map<string, NoteMaterial>> {
  const unique = [...new Set(noteIds.filter(Boolean))];
  if (!unique.length) return new Map();
  return memoisedMaterial(`${userId}:note:${[...unique].sort().join(',')}`, async () => {
    const [sets, rungPrefs] = await Promise.all([
      loadNoteChoiceSets(userId, unique),
      loadRungPreferences(userId),
    ]);
    const out = new Map<string, NoteMaterial>();
    for (const [id, set] of sets) {
      out.set(id, {
        canPassage: noteChoiceBuildable(set.passage),
        canConnect: noteChoiceBuildable(set.connect),
        canTakeaway: set.takeaway.cue != null,
        takeawayCue: set.takeaway.cue,
        ...rungPrefs(noteDislikeSubjectKey(id)),
      });
    }
    return out;
  });
}

/** A note the probe knows nothing about can be asked nothing — the safe reading, not the loud one. */
const EMPTY_NOTE_MATERIAL: NoteMaterial = {
  canPassage: false,
  canConnect: false,
  canTakeaway: false,
};

/**
 * Titles for a batch of items in one query rather than per row.
 *
 * The inbox renders at most three, but the session and the manage list do not, and a
 * per-item lookup there is a straightforward N+1 on the page a subscriber uses most.
 */
interface NoteLabelRow {
  title: string | null;
  writtenAt: Date | null;
  /** The note's own opening line, for a note with no title of its own. */
  excerpt: string | null;
  /** First passage the note cites, filled in only for notes with no usable title. */
  passage: string | null;
}

async function loadTitles(userId: string, noteIds: string[]): Promise<Map<string, NoteLabelRow>> {
  const unique = [...new Set(noteIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({
      id: Notes.id,
      title: Notes.title,
      createdAt: Notes.createdAt,
      // A prefix, not the body: this is for one line of context, and the same `left()` cap
      // the note list uses. An encrypted body is ciphertext and is never previewed.
      contentPrefix: sql<string>`left(${Notes.content}, ${REVIEW_EXCERPT_SOURCE_CHARS})`,
      contentEncrypted: Notes.contentEncrypted,
    })
    .from(Notes)
    .where(and(eq(Notes.userId, userId), inArray(Notes.id, unique)));

  const byId = new Map<string, NoteLabelRow>(
    rows.map((r) => [
      r.id,
      {
        title: displayTitle(r.title),
        writtenAt: r.createdAt,
        excerpt: r.contentEncrypted ? null : noteExcerpt(r.contentPrefix),
        passage: null,
      },
    ]),
  );

  /*
   * The passage a nameless note cites, for the ones whose body gives nothing away either.
   *
   * Queried only for the notes that still need it after the excerpt, and through both joins,
   * because a pill points at the canonical scripture child rather than at the reader's own note.
   */
  const unnamed = [...byId.entries()].filter(([, v]) => !v.title && !v.excerpt).map(([id]) => id);
  if (unnamed.length > 0) {
    const [viaChild, viaOwn] = await Promise.all([
      db
        .select({ noteId: NoteScriptureReferences.noteId, reference: ScriptureMetadata.reference })
        .from(ScriptureMetadata)
        .innerJoin(
          NoteScriptureReferences,
          eq(NoteScriptureReferences.scriptureNoteId, ScriptureMetadata.noteId),
        )
        .where(inArray(NoteScriptureReferences.noteId, unnamed)),
      db
        .select({ noteId: ScriptureMetadata.noteId, reference: ScriptureMetadata.reference })
        .from(ScriptureMetadata)
        .where(inArray(ScriptureMetadata.noteId, unnamed)),
    ]);
    for (const row of [...viaChild, ...viaOwn]) {
      const entry = byId.get(row.noteId);
      if (entry && !entry.passage) entry.passage = row.reference?.trim() || null;
    }
  }

  return byId;
}

/**
 * The rung a note item can actually answer, or null when there is nothing to ask about it.
 *
 * The stored step is nominal — a note with no links skips past "what did you link this to?"
 * rather than showing a question with no possible answer, and a note with none of the three is
 * dropped from the queue entirely. Shared with {@link buildReviewItemSummaries} so the full list
 * and the counts can never disagree about which rows exist.
 */
function noteRungFor(row: ReviewItemRow, material: Map<string, NoteMaterial>) {
  if (row.kind !== 'note' || !row.noteId) return null;
  return resolveNoteRung(
    row.ladderStep,
    material.get(row.noteId) ?? EMPTY_NOTE_MATERIAL,
    reviewSeed(row),
  );
}

/**
 * Which stored rows are rows a reader can actually be asked about, in order.
 *
 * The queue's visibility rules on their own, with no question built for any of them: a kind
 * Review no longer asks about is dropped, and so is a note the resolver can say nothing about.
 * Costs one `loadNoteMaterial` — eight batched queries — and only when the list holds notes.
 *
 * Extracted because three callers need the same answer at three different prices. The summary
 * shape below wants it and nothing else; `/api/review/inbox` wants to know *which* rows are
 * askable before it pays to build any, so it can build the three it will show instead of the
 * eight it listed; and {@link buildReviewItemViews} applies the same rules while building.
 */
export async function filterAskableReviewRows(
  userId: string,
  rows: ReviewItemRow[],
  options: { dropUnaskable?: boolean } = {},
): Promise<ReviewItemRow[]> {
  const noteIds = rows
    .filter((r) => r.kind === 'note')
    .map((r) => r.noteId)
    .filter((id): id is string => Boolean(id));
  // Started now and awaited below, beside the chapter probe rather than in front of it.
  const materialPending =
    options.dropUnaskable && noteIds.length
      ? loadNoteMaterial(userId, noteIds)
      : Promise.resolve(new Map<string, NoteMaterial>());
  // A church question is askable when its definition is published and readable.
  const churchIds = rows.filter((r) => r.kind === 'church').map((r) => r.churchExerciseId);
  const churchPending =
    options.dropUnaskable && churchIds.some(Boolean)
      ? loadChurchExerciseDefinitions(churchIds)
      : Promise.resolve(new Map<string, ChurchExerciseDefinition>());

  /*
   * Chapters need their text before we can say whether they are askable, because every rung of a
   * chapter is built out of its verses — one that could not be fetched is a prompt above nothing.
   *
   * This rule was missed when these three were first pulled out of the build loop, and it broke
   * Review in production: the inbox cut to three rows *before* building, so a chapter that the
   * build then dropped left the section short, and short enough became empty and the whole
   * section rendered nothing. The slack the inbox lists beyond its three rows exists for exactly
   * this and cutting first defeated it.
   *
   * `fetchVerseText` rather than `loadChapterMaterial`: the question here is only whether there
   * are verses at all, which is one cached read per distinct chapter, where the full material
   * load is five concurrent queries for facts only a built prompt needs.
   */
  /*
   * The account's wording, resolved once for the whole filter.
   *
   * This matters more here than it looks. The probe below decides whether a chapter is askable by
   * whether its text can be fetched, and it fetches in a translation. If the filter resolved one
   * wording and `buildReviewItemViews` resolved another, a chapter present in the first and absent
   * in the second would be counted askable and then dropped — which is precisely the production
   * failure `review-askable-rules-parity.test.ts` exists to prevent: the inbox reports three and
   * returns two. Both go through the same per-request memo, so they agree by construction.
   */
  const defaultTranslation = await loadDefaultTranslation(userId);
  const chapterRefs = options.dropUnaskable
    ? [
        ...new Set(
          rows
            .filter((r) => r.kind === 'chapter' && r.scriptureReference)
            .map((r) => `${r.scriptureReference}|${askedTranslation(r, defaultTranslation)}`),
        ),
      ]
    : [];
  const chapterHasVerses = new Map<string, boolean>();
  const [material, churchDefinitions] = await Promise.all([
    materialPending,
    churchPending,
    ...chapterRefs.map(async (key) => {
      const [reference, translation] = key.split('|');
      const parts = chapterKeyPartsFromReference(reference);
      const html = parts
        ? await fetchVerseText(chapterReferenceLabel(parts), translation).catch(() => '')
        : '';
      chapterHasVerses.set(key, Boolean(html) && splitChapterHtmlIntoVerses(html).length > 0);
    }),
  ]);

  return rows.filter((row) => {
    const kind = row.kind as ReviewItemKind;
    if (!isReviewAskableKind(kind)) return false;
    if (kind === 'note' && options.dropUnaskable && !noteRungFor(row, material)) return false;
    if (
      kind === 'church' &&
      options.dropUnaskable &&
      !churchQuestionIsAskable(row.churchExerciseId ? churchDefinitions.get(row.churchExerciseId) : undefined)
    ) {
      return false;
    }
    if (kind === 'chapter' && options.dropUnaskable) {
      const key = `${row.scriptureReference}|${askedTranslation(row, defaultTranslation)}`;
      if (!chapterHasVerses.get(key)) return false;
    }
    return true;
  });
}

/**
 * Counts and routing keys for a queue, with no question built for any row.
 *
 * See {@link ReviewItemSummary} for why this exists.
 */
export async function buildReviewItemSummaries(
  userId: string,
  rows: ReviewItemRow[],
  options: { dropUnaskable?: boolean } = {},
): Promise<ReviewItemSummary[]> {
  const askable = await filterAskableReviewRows(userId, rows, options);
  return askable.map((row) => ({
    id: row.id,
    kind: row.kind as ReviewItemKind,
    status: row.status as ReviewItemStatus,
    recallState: row.recallState as RecallState,
    dueAt: row.dueAt.toISOString(),
    scriptureReference: row.scriptureReference,
    noteId: row.noteId,
  }));
}

/**
 * The node a row's framing line reads its counters from.
 *
 * Kind first, always: `lastVerseOf` does not normalise a chapter-only reference, so a chapter row
 * must never reach the verse branch.
 */
function framingNodeKeyFor(row: ReviewItemRow): string | null {
  if (row.kind === 'note' && row.noteId) return studyNodeKey.note(row.noteId);
  if (row.kind === 'chapter' && row.scriptureReference) {
    const parts = chapterKeyPartsFromReference(row.scriptureReference);
    return parts ? studyNodeKey.chapter(parts) : null;
  }
  if (row.kind === 'verse' && row.scriptureReference) {
    const at = lastVerseOf(row.scriptureReference);
    return at ? studyNodeKey.verse(at) : null;
  }
  return null;
}

/**
 * The facts a framing line is chosen from, loaded once for the whole build.
 *
 * Counters live on the Study Bible layer, keyed the way the engine keys them; a reader's own
 * marks in the Bible reader are keyed by reference. Both are one query over the batch.
 */
function loadFramingFacts(userId: string, rows: readonly ReviewItemRow[]) {
  const nodeKeys = rows.map(framingNodeKeyFor).filter((key): key is string => Boolean(key));
  const references = [
    ...new Set(rows.map((row) => row.scriptureReference?.trim()).filter((r): r is string => Boolean(r))),
  ];
  return Promise.all([
    nodeKeys.length
      ? db
          .select({
            nodeKey: UserNodeStates.nodeKey,
            revisitCount: UserNodeStates.revisitCount,
            firstStudiedAt: UserNodeStates.firstStudiedAt,
            // When it was last turned to, for the chapter framing line.
            lastSeenAt: UserNodeStates.lastSeenAt,
          })
          .from(UserNodeStates)
          .where(and(eq(UserNodeStates.userId, userId), inArray(UserNodeStates.nodeKey, nodeKeys)))
      : Promise.resolve([]),
    references.length
      ? db
          .select({
            reference: StudyThreadEntries.scriptureReference,
            excerpt: StudyThreadEntries.scripturePassageExcerpt,
          })
          .from(StudyThreadEntries)
          .where(
            and(
              eq(StudyThreadEntries.userId, userId),
              isNull(StudyThreadEntries.parentNoteId),
              /*
               * By chapter, not by exact reference: a verse split out of a range the reader marked
               * in one drag ("John 15:5-7") is keyed "John 15:6", which no mark spells. The
               * chapter prefix finds the range; `marksCoveringReference` decides containment.
               */
              or(
                inArray(StudyThreadEntries.scriptureReference, references),
                ...chapterPrefixesOf(references).map((prefix) =>
                  like(StudyThreadEntries.scriptureReference, `${prefix}:%`),
                ),
              ),
            ),
          )
      : Promise.resolve([]),
  ]);
}

/** "John 15" for each verse reference, deduplicated: the LIKE prefixes a covering mark starts with. */
function chapterPrefixesOf(references: readonly string[]): string[] {
  const out = new Set<string>();
  for (const reference of references) {
    const at = lastVerseOf(reference);
    // Only references that are verses: a chapter row's reference is already matched exactly.
    if (at && /:\d/.test(reference)) out.add(`${at.book} ${at.chapter}`);
  }
  return [...out];
}

/**
 * Every mark's excerpt that takes in this reference, longest first.
 *
 * Exact matches always count; otherwise the mark must cover the reference's (last) verse, so a
 * range highlight answers for each verse inside it. `readerSpanFragment` then finds the words
 * that fall inside the verse being asked about.
 */
function marksCoveringReference(
  marks: readonly { reference: string | null; excerpt: string | null }[],
  reference: string,
): string[] {
  const wanted = reference.trim().toLowerCase();
  const at = /:\d/.test(reference) ? lastVerseOf(reference) : null;
  const out: string[] = [];
  for (const mark of marks) {
    const ref = mark.reference?.trim();
    const excerpt = mark.excerpt?.trim();
    if (!ref || !excerpt) continue;
    if (ref.toLowerCase() === wanted || (at && referenceCoversVerse(ref, at))) out.push(excerpt);
  }
  return out.sort((a, b) => b.length - a.length);
}

export async function buildReviewItemViews(
  userId: string,
  rows: ReviewItemRow[],
  /**
   * Drop note items the resolver can ask nothing about.
   *
   * True when assembling a queue, false when rebuilding one item the caller already has in hand
   * — a route that just recorded an outcome must get its item back, not an empty array.
   */
  options: { dropUnaskable?: boolean } = {},
): Promise<ReviewItemView[]> {
  /*
   * The account's wording is resolved once for the whole build and passed to every material load
   * below — the same memoised answer the askable filter, the reveal and the grader get.
   *
   * Four independent loads, side by side — they ran one after another, each waiting on a round
   * trip whose answer the next did not need. Only note items need the note material, and only
   * they pay for it.
   */
  const [defaultTranslation, titles, material, [nodes, marks], churchDefinitions] = await Promise.all([
    loadDefaultTranslation(userId),
    loadTitles(
      userId,
      rows.flatMap((r) => [r.noteId, r.secondaryNoteId].filter((id): id is string => Boolean(id))),
    ),
    loadNoteMaterial(
      userId,
      rows.filter((r) => r.kind === 'note').map((r) => r.noteId).filter((id): id is string => Boolean(id)),
    ),
    loadFramingFacts(userId, rows),
    // A church's questions, and the passages it taught: one query for whichever rows are either.
    loadChurchExerciseDefinitions(rows.map((r) => r.churchExerciseId)),
  ]);

  const nodeByKey = new Map(nodes.map((n) => [n.nodeKey, n]));
  /*
   * The reader's marks per row reference, by containment — so a verse inside a range they
   * highlighted reads "You marked this" and opens on their own words, like one marked alone.
   */
  const readerSpans = new Map<string, string[]>();
  for (const row of rows) {
    const reference = row.scriptureReference?.trim();
    if (reference && !readerSpans.has(reference.toLowerCase())) {
      readerSpans.set(reference.toLowerCase(), marksCoveringReference(marks, reference));
    }
  }
  const markedReferences = new Set(
    [...readerSpans].filter(([, excerpts]) => excerpts.length > 0).map(([reference]) => reference),
  );

  // One probe per passage per build, however many rows share it.
  const materialCache = new Map<string, Promise<VerseKnowledgeMaterial>>();
  const materialFor = (reference: string, translation: string) => {
    const key = `${reference.toLowerCase()}|${translation}`;
    let pending = materialCache.get(key);
    if (!pending) {
      pending = loadVerseMaterial(userId, reference, translation);
      materialCache.set(key, pending);
    }
    return pending;
  };
  const chapterMaterialCache = new Map<string, Promise<ChapterKnowledgeMaterial>>();
  const chapterMaterialFor = (reference: string, translation: string) => {
    const key = `${reference.toLowerCase()}|${translation}`;
    let pending = chapterMaterialCache.get(key);
    if (!pending) {
      pending = loadChapterMaterial(userId, reference, translation);
      chapterMaterialCache.set(key, pending);
    }
    return pending;
  };

  /*
   * Warm every row's text and material at once, before the loop reads them one at a time.
   *
   * The loop below awaits per row — a verse fetch here, a knowledge probe there — which turned
   * a sitting of four into four round trips end to end while the reader watched an empty card.
   * Both awaits already go through per-build caches, so priming them in parallel leaves the
   * loop's logic untouched and its awaits already resolved.
   */
  await Promise.all(
    rows.flatMap((row) => {
      if (!row.scriptureReference) return [];
      const translation = askedTranslation(row, defaultTranslation);
      if (row.kind === 'chapter') return [chapterMaterialFor(row.scriptureReference, translation)];
      if (row.kind !== 'verse') return [];
      /*
       * `materialFor` alone: `loadVerseMaterial` already fetches this exact text internally to
       * fill `.text`, so a second, separate `fetchVerseText` call here paid for a round trip
       * whose result was thrown away the moment it resolved. The loop below reads `.text` off
       * the material instead of re-fetching — see there.
       */
      const warm: Promise<unknown>[] = [materialFor(row.scriptureReference, translation)];
      return warm;
    }),
  );


  const views: ReviewItemView[] = [];
  for (const row of rows) {
    const kind = row.kind as ReviewItemKind;
    const primary = row.noteId ? titles.get(row.noteId) ?? null : null;
    const noteTitle = primary?.title ?? null;
    const secondaryNoteTitle = row.secondaryNoteId
      ? titles.get(row.secondaryNoteId)?.title ?? null
      : null;
    /*
     * A row for a kind Review no longer asks about — always, not only when dropping unaskable
     * notes. These exist in the table from before the open questions moved to Home, and there
     * is no prompt left to render for them. Checked first: a Thread row used to pay a title
     * query on its way to being thrown away.
     */
    if (!isReviewAskableKind(kind)) continue;

    const churchDefinition = row.churchExerciseId ? churchDefinitions.get(row.churchExerciseId) : undefined;
    // A church question whose definition is gone, unpublished or unreadable has nothing to ask.
    if (kind === 'church' && options.dropUnaskable && !churchQuestionIsAskable(churchDefinition)) continue;

    /*
     * A note is asked the rung it can answer, not the rung it has climbed to. The stored step
     * is nominal; a note with no links skips past "what did you link this to?" rather than
     * showing a question with no possible answer.
     */
    const noteRung = noteRungFor(row, material);
    const takeawayCue =
      noteRung === 'note.takeaway' && row.noteId ? material.get(row.noteId)?.takeawayCue ?? null : null;

    /*
     * A note the resolver can ask nothing about is not shown at all.
     *
     * The floor in `review-opportunities.ts` stops new ones being created, but items made before
     * the note ladder existed are already in the table, and every one of them is a note with no
     * name, no cited passage and no link. Falling back to the ladder's own wording would print
     * "Which of your notes says this?" above no question — which is what the first preview did.
     * These notes are not lost: they are exactly what the Home mark-a-note suggestion is for.
     */
    if (kind === 'note' && !noteRung && options.dropUnaskable) continue;

    const verseMaterial =
      kind === 'verse' && row.scriptureReference
        ? await materialFor(row.scriptureReference, askedTranslation(row, defaultTranslation))
        : undefined;
    const chapterMaterial =
      kind === 'chapter' && row.scriptureReference
        ? await chapterMaterialFor(row.scriptureReference, askedTranslation(row, defaultTranslation))
        : undefined;
    /*
     * A chapter whose text could not be fetched has no exercise on any rung — every one of
     * them is built from the verses — and would reach the dock as a prompt above nothing.
     * Dropped the way a note with nothing to ask about is dropped.
     */
    if (kind === 'chapter' && options.dropUnaskable && !chapterMaterial?.verses.length) continue;

    /*
     * The recognize rung shows a fragment of the verse, so it needs the text.
     *
     * Read off `verseMaterial.text` rather than fetched again: `loadVerseMaterial` already holds
     * the stripped text as one of six things it loads in parallel, and issuing a second
     * `fetchVerseText` here for the same reference and translation was a second, unwarmed round
     * trip for a value already sitting in hand. Every other prompt is built from titles and
     * references alone.
     */
    let cue: string | null = null;
    if (kind === 'verse' && row.ladderStep === 0 && verseMaterial?.text) {
      // The words the reader marked while reading, where they marked any; the opening otherwise.
      const span = readerSpanFragment(
        row.scriptureReference ? readerSpans.get(row.scriptureReference.trim().toLowerCase()) : null,
        verseMaterial.text,
      );
      cue = verseCue(span ?? verseMaterial.text);
    }
    /*
     * Which tier this rung is asking at, resolved *before* the prompt so the instruction can
     * describe the exercise the reveal is about to build. "Write it from memory" printed above
     * two thirds of the verse is the app misdescribing its own question, and the staged rungs
     * made that reachable — so the prompt takes the same `pass` the builder will.
     *
     * Resolved through `verseRungFor` here and again inside `reviewPromptFor`, which is free
     * (both are pure over the same inputs) and is the only way to keep one resolver.
     */
    const promptSeed = reviewSeed(row);
    const promptPass =
      kind === 'verse' ? verseRungFor(row.ladderStep, promptSeed, verseMaterial).pass : 0;
    const promptTier = askedTier(promptPass, row);
    const { key, prompt } = reviewPromptFor(
      {
        kind,
        reviewCount: row.reviewCount,
        ladderStep: row.ladderStep,
        id: row.id,
        material: verseMaterial,
        chapterMaterial,
        churchKind: churchDefinition?.kind ?? null,
      },
      {
        authoredPrompt: churchDefinition?.prompt ?? null,
        reference: row.scriptureReference,
        noteTitle,
        secondaryNoteTitle,
        cue,
        recallMode: kind === 'verse' ? verseRecallMode(promptTier) : null,
        keywordCount: kind === 'verse' ? verseKeywordsCount(promptTier) : null,
        initialsTier: kind === 'verse' ? (verseInitialsShare(promptTier) >= 1 ? 2 : 0) : null,
      },
    );

    const resolvedKey = noteRung ?? key;
    /*
     * When the verse's own address is the answer, the row leads with a fragment of the verse
     * instead of the reference — unique, and not a spoiler.
     */
    let subjectCue: string | null = cue;
    if (
      (resolvedKey === 'verse.locate' || resolvedKey === 'verse.book') &&
      row.scriptureReference
    ) {
      // `verseMaterial` is always set here — locate/book are verse-only rungs — so this is a
      // property read, not the third fetch of the same passage it used to be.
      if (!subjectCue && verseMaterial?.text) subjectCue = verseCue(verseMaterial.text);
    } else if (resolvedKey !== 'verse.recognize') {
      subjectCue = null;
    }
    const framingNodeKey = framingNodeKeyFor(row);
    const node = framingNodeKey ? nodeByKey.get(framingNodeKey) : undefined;
    const seed = promptSeed;
    const pass =
      kind === 'verse'
        ? promptPass
        : kind === 'chapter'
          ? chapterRungFor(row.ladderStep, seed, chapterMaterial).pass
          : 0;
    /*
     * Anything a church put here says so, and says nothing else: "From Youth." A reader fact
     * ("you keep coming back to this") would be true of the passage but would hide whose
     * question it is, which is the thing the reader needs to know.
     */
    const framing = kind === 'church' || row.origin === 'church'
      ? churchFraming(churchDefinition?.channelTitle)
      : reviewFraming(
      {
        kind: kind === 'note' ? 'note' : kind === 'chapter' ? 'chapter' : 'verse',
        rungKey: resolvedKey,
        identityIsAnswer: rungIdentityIsTheAnswer({ kind, ladderStep: row.ladderStep, promptKey: resolvedKey }),
        pass,
        recallState: row.recallState as RecallState,
        revisitCount: node?.revisitCount ?? 0,
        citedInNotes: verseMaterial?.citedInNotes ?? chapterMaterial?.citedInNotes ?? 0,
        firstStudiedAt: node?.firstStudiedAt?.toISOString() ?? null,
        topTheme: verseMaterial?.themes[0] ?? null,
        person: verseMaterial?.people[0] ?? (chapterMaterial ? askablePeople(chapterMaterial.people)[0] ?? null : null),
        crossRefCount: verseMaterial?.crossRefTotal ?? 0,
        // A chapter is "marked" when the reader highlighted a verse in it.
        readerMarked:
          (chapterMaterial?.highlightedNumbers.length ?? 0) > 0 ||
          Boolean(row.scriptureReference && markedReferences.has(row.scriptureReference.trim().toLowerCase())),
        /*
         * Reading facts. The timestamp comes from the reading log, not from the node's
         * `lastSeenAt` — that is the last touch of any kind, and answering a review about a
         * chapter bumps it, so the row would tell the reader they had read something today
         * when what they did today was answer a question about it. The count is the node's
         * `revisitCount`, which only reading ever increments on a chapter.
         */
        lastReadAt: chapterMaterial?.lastReadAt?.toISOString() ?? null,
        readCount: kind === 'chapter' ? node?.revisitCount ?? 0 : 0,
      },
      `${row.id}:framing`,
    );

    views.push({
      id: row.id,
      kind,
      framing,
      // Real context on the note rungs too: `fillReviewPrompt(noteRung, {})` was throwing the
      // note's own name away, so every note prompt rendered in its nameless form.
      /*
       * The Takeaway card names the note by its cue — the title when it names the note, else
       * "your note on {passage}" — and never by its opening line, which is often the takeaway.
       */
      prompt: noteRung
        ? fillReviewPrompt(
            noteRung,
            noteRung === 'note.takeaway'
              ? { noteTitle: takeawayCue }
              : { reference: row.scriptureReference, noteTitle },
          )
        : prompt,
      task: reviewTaskFor(noteRung ?? key),
      exercise: (() => {
        const family = reviewExerciseFamily(noteRung ?? key);
        return { id: family.id, label: family.label, icon: family.icon, typed: family.typed };
      })(),
      promptKey: noteRung ?? key,
      recallState: row.recallState as RecallState,
      status: row.status as ReviewItemStatus,
      origin: row.origin as ReviewItemOrigin,
      dueAt: row.dueAt.toISOString(),
      reviewCount: row.reviewCount,
      ladderStep: row.ladderStep,
      noteTitle,
      secondaryNoteTitle,
      scriptureReference: row.scriptureReference,
      noteId: row.noteId,
      challengeId: row.challengeId,
      noteLabel: takeawayCue ?? noteTitle ?? primary?.excerpt ?? primary?.passage ?? null,
      noteContext: noteRung === 'note.takeaway' ? null : primary?.excerpt ?? null,
      noteWrittenAt: primary?.writtenAt?.toISOString() ?? null,
      sourceLabel: row.sourceLabel,
      sourceAt: row.sourceAt?.toISOString() ?? null,
      cue: subjectCue,
      translation: askedTranslation(row, defaultTranslation),
    });
  }
  return views;
}

/** What a reader with no stored preferences, or an unreadable one, resolves with. */
const NO_RUNG_PREFERENCES: RungPreferences = { skip: new Set(), prefer: new Set() };
const CHILD_RUNG_PREFERENCES: RungPreferences = { skip: new Set(['verse.initials']), prefer: new Set() };

/**
 * The reader's exercise preferences, memoised with the material.
 *
 * A sitting resolves a rung for every item in it, and each resolution needs the same set. This
 * was cleared on the next tick, so it merged only the reads that happened to overlap — and the
 * view build, the askable filter and eight exercise builds each read it again, one after another.
 * On the material's own window instead: the material already carries these preferences for its
 * three seconds, so nothing new can go stale, and Settings calls `forgetReviewMaterial` so a saved
 * preference is honoured on the very next read.
 */
async function loadPreferredEmphasis(userId: string): Promise<RungPreferences> {
  /*
   * A child has no exercise settings. Their step 1 is the word-bank blanks rather than typing a
   * verse back from its first letters — a walk past `verse.initials` exactly as a reader's Less
   * would be, so the ladder, its schedule and its floor are unchanged.
   */
  if (isChildReader(userId)) return CHILD_RUNG_PREFERENCES;
  return memoisedMaterial(`${userId}:emphasis`, async () => {
    try {
      const [row] = await db
        .select({ value: UserMetadata.reviewExerciseSettings })
        .from(UserMetadata)
        .where(eq(UserMetadata.userId, userId))
        .limit(1);
      return rungPreferencesFor(parseReviewExerciseSettings(row?.value ?? null));
    } catch {
      /*
       * An unreadable preference is "no preferences", never a broken queue. This runs before the
       * column exists on a database the migration has not reached, and Review working is worth
       * more than a preference being honoured a deploy early.
       */
      return NO_RUNG_PREFERENCES;
    }
  });
}

/**
 * The wording this reader's questions are asked in, read once per request.
 *
 * Review had no answer to this at all. Every passage it fetched, graded and handed back was
 * fetched with a hard-coded `'NET'` at twenty-six sites, so a reader whose default is NLT was
 * asked NET questions — and, because the gaps in a cloze are *that* translation's words and the
 * first letters are its letters, marked wrong for correctly knowing the wording they actually
 * read. `UserMetadata.defaultTranslation` has existed the whole time; nothing in this file read it.
 *
 * Memoised beside `loadPreferredEmphasis` and for the same reason: a sitting resolves a rung for
 * every item in it and each one needs the same answer. The stronger reason is the one
 * `loadRungPreferences` states next door — the list, the reveal, the grader and the truth must
 * resolve the *same* thing, or the reader is marked against text they were never shown. A read per
 * item could answer differently mid-request if the row changed underneath it; one read cannot.
 *
 * Wraps `getUserDefaultTranslation` rather than repeating its fallback, so there is one definition
 * of "what this account reads in" and the daily passage and Review cannot drift apart.
 */
async function loadDefaultTranslation(userId: string): Promise<string> {
  return memoisedMaterial(`${userId}:translation`, async () => {
    try {
      return await getUserDefaultTranslation(userId);
    } catch {
      // The same bargain `loadPreferredEmphasis` makes: a preference that cannot be read is the
      // default, never a broken queue.
      return DEFAULT_REVIEW_TRANSLATION;
    }
  });
}

/**
 * The reader's thumbs-down votes, read once per request and memoised the same way.
 *
 * Narrow by construction: `disliked` rows are the rarest thing in the log, and the cap is there so
 * a pathological account cannot make a rung resolution unbounded. Not windowed, because a vote on
 * one item is honoured on that item for good — see `dislikedRungsBySubject`; the family tally
 * takes its thirty days from the same rows below. Joined to the item for what it asks about,
 * since the material a rung is resolved from is loaded by note and by passage. The tally is done
 * in JS rather than SQL so the rung-to-family mapping stays derived from `FAMILY_BY_KEY` — see
 * `review-exercise-feedback.ts`.
 */
const DISLIKE_ROW_CAP = 500;

interface DislikeLogRow extends ReviewDislikeSubjectRow {
  createdAt: Date;
}

async function loadDislikeLog(userId: string): Promise<DislikeLogRow[]> {
  return memoisedMaterial(`${userId}:dislikes`, async () => {
    try {
      const rows = await db
        .select({
          reviewItemId: ReviewEvents.reviewItemId,
          rungKey: ReviewEvents.rungKey,
          createdAt: ReviewEvents.createdAt,
          noteId: ReviewItems.noteId,
          scriptureReference: ReviewItems.scriptureReference,
        })
        .from(ReviewEvents)
        .innerJoin(ReviewItems, eq(ReviewItems.id, ReviewEvents.reviewItemId))
        .where(
          and(
            eq(ReviewEvents.userId, userId),
            eq(ReviewEvents.action, 'disliked'),
            isNotNull(ReviewEvents.rungKey),
          ),
        )
        .orderBy(desc(ReviewEvents.createdAt))
        .limit(DISLIKE_ROW_CAP);
      return rows as DislikeLogRow[];
    } catch {
      /*
       * The same bargain `loadPreferredEmphasis` strikes: on a database the migration has not
       * reached, `rungKey` does not exist and this throws. A Review that asks without leaning
       * away is worth far more than a Review that will not open.
       */
      return [];
    }
  });
}

/** The family tally's rows: the log inside its thirty-day window. */
async function loadRecentDislikes(userId: string): Promise<ReviewDislikeRow[]> {
  const since = reviewDislikeWindowStart(new Date()).getTime();
  return (await loadDislikeLog(userId))
    .filter((row) => row.createdAt.getTime() >= since)
    .map(({ reviewItemId, rungKey }) => ({ reviewItemId, rungKey }));
}

/** What the reader thumbed down on each note and passage, keyed as the material loaders key it. */
async function loadSubjectDislikes(userId: string): Promise<Map<string, Set<ReviewPromptKey>>> {
  return dislikedRungsBySubject(await loadDislikeLog(userId));
}

/**
 * Everything that moves a rung: the reader's emphasis, and what they keep thumbing down.
 *
 * One function, because the list, the reveal, the grader and the truth must resolve the same rung
 * from the same material — if the halves entered by different doors they could diverge. Both
 * halves fail soft to empty, and neither can make a question impossible: Less and quieting join
 * `material.skip`, which every walk treats as a reason to move on rather than a reason to stop,
 * and More only weights a draw. Which of the two wins where they disagree is
 * `mergeRungPreferences`.
 *
 * Returns a lookup for one subject's preferences rather than one set, because a thumbs-down on a
 * single passage is folded into that passage's walk alone — `withSubjectDislikes`.
 */
async function loadRungPreferences(
  userId: string,
): Promise<(subjectKey: string | null) => ReturnType<typeof withSubjectDislikes>> {
  const [preferred, dislikes, bySubject] = await Promise.all([
    loadPreferredEmphasis(userId),
    loadRecentDislikes(userId),
    loadSubjectDislikes(userId),
  ]);
  const merged = mergeRungPreferences(preferred, dislikes);
  return (subjectKey) => withSubjectDislikes(merged, subjectKey ? bySubject.get(subjectKey) : undefined);
}

/**
 * The tally behind the vote's toast — read after a vote lands, so it bypasses the memo.
 *
 * Drops every memoised material for the reader, not only the log: a thumbs-down changes the rung
 * its passage or note resolves to, and the material built a moment ago still carries the old walk.
 */
export async function reviewDislikeRowsFor(userId: string): Promise<ReviewDislikeRow[]> {
  forgetReviewMaterial(userId);
  return loadRecentDislikes(userId);
}

/**
 * Drop everything memoised for this reader, for a write that changes what a rung resolves to —
 * a saved exercise preference, a new default translation. Without it the next few seconds of
 * reads would still be asked the old way.
 */
export function forgetReviewMaterial(userId: string): void {
  const prefix = `${userId}:`;
  for (const key of materialMemo.keys()) if (key.startsWith(prefix)) materialMemo.delete(key);
}

/** Verse text arrives as formatted HTML with superscript verse numbers. */
export function stripHtml(html: string): string {
  return html
    .replace(/<sup[^>]*>.*?<\/sup>/gs, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Every list here takes a `ReviewScope`: a reader with Plus sees everything they hold, and a
 * reader Review is free to through their church sees church rows only. Both only ever see a
 * church row they still hold — see `churchItemHeldSql`.
 */
const FULL_SCOPE: ReviewScope = { access: 'full' };

export async function listDueReviewItems(
  userId: string,
  limit: number,
  now: Date = new Date(),
  scope: ReviewScope = FULL_SCOPE,
): Promise<ReviewItemRow[]> {
  return (await db
    .select()
    .from(ReviewItems)
    .where(
      and(
        eq(ReviewItems.userId, userId),
        eq(ReviewItems.status, 'active'),
        lte(ReviewItems.dueAt, now),
        reviewScopeSql(scope),
      ),
    )
    .orderBy(ReviewItems.dueAt)
    .limit(limit)) as ReviewItemRow[];
}

/** Active items not yet due, soonest first — the pool a mixed sitting may pull from. */
export async function listUpcomingReviewItems(
  userId: string,
  limit: number,
  now: Date = new Date(),
  scope: ReviewScope = FULL_SCOPE,
): Promise<ReviewItemRow[]> {
  return (await db
    .select()
    .from(ReviewItems)
    .where(
      and(
        eq(ReviewItems.userId, userId),
        eq(ReviewItems.status, 'active'),
        gt(ReviewItems.dueAt, now),
        reviewScopeSql(scope),
      ),
    )
    .orderBy(ReviewItems.dueAt)
    .limit(limit)) as ReviewItemRow[];
}

/**
 * How many distinct items were answered since `since` — the reader's local midnight.
 *
 * Distinct, not events: an item answered on its second go writes one outcome row, but a practice
 * pass or a re-ask would write another, and a day that counted those twice would claim a sitting
 * of eight had been finished after six.
 *
 * Only the three outcomes count. `shown` is not an answer.
 */
export async function countReviewedSince(userId: string, since: Date): Promise<number> {
  try {
    const rows = await db
      .selectDistinct({ id: ReviewEvents.reviewItemId })
      .from(ReviewEvents)
      .where(
        and(
          eq(ReviewEvents.userId, userId),
          gte(ReviewEvents.createdAt, since),
          inArray(ReviewEvents.action, [...REVIEW_OUTCOMES]),
        ),
      );
    return rows.length;
  } catch (error) {
    /* A database without the events table yet is a day with nothing answered, not a broken
       Activity page — the same rule the inbox route applies to a missing ReviewItems. */
    if (isReviewTableMissing(error)) return 0;
    throw error;
  }
}

/**
 * What the reader now holds from today: items answered since the local day start whose recall
 * has reached "You have this". Read only once the day's sitting is done, to name a few on the
 * done card — what the sitting left them with, rather than a count of what they did.
 */
export async function listHeldSince(userId: string, since: Date, limit = 3): Promise<ReviewItemRow[]> {
  try {
    return await db
      .select()
      .from(ReviewItems)
      .where(
        and(
          eq(ReviewItems.userId, userId),
          eq(ReviewItems.status, 'active'),
          eq(ReviewItems.recallState, 'durable'),
          gte(ReviewItems.lastReviewedAt, since),
        ),
      )
      .orderBy(desc(ReviewItems.lastReviewedAt))
      .limit(limit);
  } catch (error) {
    if (isReviewTableMissing(error)) return [];
    throw error;
  }
}

/**
 * Today's sitting, composed once for both surfaces that ask for one.
 *
 * The inbox and the session route each built this themselves, in the same four steps, and the
 * ordering of those steps is load-bearing in a way that reads as an optimisation waiting to
 * happen: fetch, then drop the unaskable, then cut to the cap, and only then build. Cutting
 * before building looked equivalent once and was not — a chapter whose text cannot be fetched is
 * only discoverable during the build, so a late drop ate a visible row instead of a spare one,
 * and the Review section rendered nothing at all in production. One function, so there is one
 * copy of that order rather than two that can drift apart.
 */
export async function composeTodaySittingFor(
  userId: string,
  options: { since: Date | null; cap: number; slack: number; now: Date; scope?: ReviewScope },
): Promise<{
  rows: ReviewItemRow[];
  answered: number;
  /** Every askable due row, so a caller can answer "is there more" against what it showed. */
  askableDue: ReviewItemRow[];
  /** The due query came back full, so there is more behind it than was fetched. */
  dueHitLimit: boolean;
}> {
  const { since, cap, slack, now } = options;
  const scope = options.scope ?? FULL_SCOPE;
  const dueLimit = cap + 1 + slack;
  // Three independent reads, side by side; the count used to go first, alone.
  const [answered, due, upcoming] = await Promise.all([
    since ? countReviewedSince(userId, since) : Promise.resolve(0),
    listDueReviewItems(userId, dueLimit, now, scope),
    listUpcomingReviewItems(userId, cap, now, scope),
  ]);
  /* A church's questions never crowd a Plus reader's own study: at most a few per sitting. */
  const [askableDue, askableUpcoming] = await Promise.all([
    filterAskableReviewRows(userId, due, { dropUnaskable: true }).then((rows) => capChurchShare(rows, scope)),
    filterAskableReviewRows(userId, upcoming, { dropUnaskable: true }).then((rows) => capChurchShare(rows, scope)),
  ]);
  const withKey = (row: ReviewItemRow) => ({ ...row, groupKey: sessionGroupKeyFor(row) });
  const common = { answered, askableDue, dueHitLimit: due.length >= dueLimit };

  /* Without a trustworthy local midnight there is no day to measure, so this behaves exactly as
     it did before: compose the mix, and report no progress rather than a wrong one. */
  if (!since) {
    return {
      ...common,
      rows: composeSitting(askableDue.map(withKey), askableUpcoming.map(withKey), cap, now),
      answered: 0,
    };
  }

  const { rows } = todaySitting(
    askableDue.map(withKey),
    askableUpcoming.map(withKey),
    answered,
    since,
    cap,
    now,
  );
  return { ...common, rows };
}

export async function listReviewItems(
  userId: string,
  status?: ReviewItemStatus,
  scope: ReviewScope = FULL_SCOPE,
): Promise<ReviewItemRow[]> {
  const where = status
    ? and(eq(ReviewItems.userId, userId), eq(ReviewItems.status, status), reviewScopeSql(scope))
    : and(eq(ReviewItems.userId, userId), reviewScopeSql(scope));
  return (await db
    .select()
    .from(ReviewItems)
    .where(where)
    .orderBy(ReviewItems.dueAt)
    .limit(200)) as ReviewItemRow[];
}

/**
 * When the next thing is scheduled to come back, or null when nothing is.
 *
 * For the one line an empty queue is allowed to say. A date is not a count of what is owed —
 * the thing this feature's vocabulary refuses — it is the opposite: a reason to put the app
 * down. Only ever read when there is nothing due, so a normal sitting pays nothing for it, and
 * it runs straight down the index the inbox already uses.
 */
export async function nextScheduledReviewAt(
  userId: string,
  now: Date = new Date(),
  scope: ReviewScope = FULL_SCOPE,
): Promise<Date | null> {
  const row = first(
    await db
      .select({ dueAt: ReviewItems.dueAt })
      .from(ReviewItems)
      .where(
        and(
          eq(ReviewItems.userId, userId),
          eq(ReviewItems.status, 'active'),
          gt(ReviewItems.dueAt, now),
          reviewScopeSql(scope),
        ),
      )
      .orderBy(ReviewItems.dueAt)
      .limit(1),
  );
  return row?.dueAt ? new Date(row.dueAt) : null;
}

/**
 * One item, if this reader may act on it in this scope. A church-only reader cannot reach their
 * own (Plus) rows through here — otherwise a lapsed subscriber connected to a church would keep
 * reviewing their own study for free — and nobody reaches a church row they no longer hold.
 */
export async function getReviewItem(
  userId: string,
  id: string,
  scope: ReviewScope = FULL_SCOPE,
): Promise<ReviewItemRow | null> {
  const row = first(
    await db
      .select()
      .from(ReviewItems)
      .where(and(eq(ReviewItems.id, id), eq(ReviewItems.userId, userId), reviewScopeSql(scope)))
      .limit(1),
  );
  return (row as ReviewItemRow | undefined) ?? null;
}

export interface CreateReviewItemInput {
  kind: ReviewItemKind;
  noteId?: string | null;
  secondaryNoteId?: string | null;
  studyThreadEntryId?: string | null;
  scriptureReference?: string | null;
  translation?: string | null;
  origin?: ReviewItemOrigin;
  challengeId?: string | null;
  /** Engine only: why this is here, in the reader's words. See study-bible-source-copy.ts. */
  sourceLabel?: string | null;
  sourceAt?: Date | null;
  /**
   * Opening rung. Engine sittings stagger this so five new verses are not the same exercise.
   * User-added items omit it and start at 0.
   */
  ladderStep?: number;
}

export function reviewSourceKey(input: {
  kind: ReviewItemKind;
  noteId?: string | null;
  secondaryNoteId?: string | null;
  studyThreadEntryId?: string | null;
  scriptureReference?: string | null;
  /** A church exercise's id. Wins over every other field, whatever the kind. */
  churchExerciseId?: string | null;
}): string | null {
  /*
   * A church item is keyed by the church's exercise, never by the passage: `church:<id>` sits
   * beside the reader's own `verse:john 3:16`, so a church asking about a verse the reader
   * already reviews neither collides with nor takes over the reader's own row.
   */
  if (input.churchExerciseId) return `church:${input.churchExerciseId}`;
  switch (input.kind) {
    case 'church':
      return null;
    case 'note':
    case 'thread':
      return input.noteId ? `${input.kind}:${input.noteId}` : null;
    case 'highlight':
      return input.studyThreadEntryId ? `highlight:${input.studyThreadEntryId}` : null;
    case 'verse':
      return input.scriptureReference
        ? `verse:${input.scriptureReference.trim().toLowerCase()}`
        : null;
    case 'chapter': {
      // The node key itself — `chapter:John|3` — since a chapter has one canonical spelling.
      const parts = input.scriptureReference ? chapterKeyPartsFromReference(input.scriptureReference) : null;
      return parts ? nodeKey.chapter(parts) : null;
    }
    case 'connection': {
      if (!input.noteId || !input.secondaryNoteId) return null;
      // Sorted, so a link added from either end is one review item.
      const [a, b] = [input.noteId, input.secondaryNoteId].sort();
      return `connection:${a}:${b}`;
    }
  }
}

async function ownsNote(userId: string, noteId: string): Promise<boolean> {
  const row = first(
    await db
      .select({ id: Notes.id })
      .from(Notes)
      .where(and(eq(Notes.id, noteId), eq(Notes.userId, userId)))
      .limit(1),
  );
  return Boolean(row);
}

export interface CreateReviewItemResult {
  item: ReviewItemRow;
  created: boolean;
}

/**
 * Add something to Review, or hand back what is already there.
 *
 * Refuses the retired kinds before it touches the database. A highlight, a link and a Thread
 * were all asked open questions with no answer to mark, and those moved to Home.
 *
 * Idempotent by `sourceKey`, and the existing row is returned rather than an error: the
 * reader tapping "Add to Review" on a note they already added meant "make sure this is in
 * Review", and it now is. A 409 would be technically accurate and useless.
 */
export async function createReviewItem(
  userId: string,
  input: CreateReviewItemInput,
  now: Date = new Date(),
): Promise<CreateReviewItemResult | { error: string }> {
  // Before anything is read or written: these kinds have no question left to ask.
  if (!isReviewAskableKind(input.kind)) {
    return { error: 'Review asks about notes, passages and chapters; Threads and links are on Home now' };
  }

  const noteId = input.noteId?.trim() || null;
  const secondaryNoteId = input.secondaryNoteId?.trim() || null;

  if (noteId && !(await ownsNote(userId, noteId))) return { error: 'Note not found' };
  if (secondaryNoteId && !(await ownsNote(userId, secondaryNoteId))) {
    return { error: 'Note not found' };
  }

  /*
   * A note the ladder cannot ask about is refused, with a reason the reader can act on.
   *
   * Not a failure — the note is fine. It just has no body to quote, no passage cited and no
   * link drawn, so every question would be one we invented rather than one they can answer.
   * Citing a passage or linking it to something makes it reviewable.
   */
  if (input.kind === 'note' && noteId && !(await noteHasReviewableMaterial(userId, noteId))) {
    return { error: 'Nothing to ask about yet — write a little more, cite a passage or link it to another note' };
  }

  // A verse item made from a highlight inherits that highlight's reference and translation:
  // without it the row has no subject at all, since `verse` is keyed by reference.
  let scriptureReference = input.scriptureReference?.trim() || null;
  let translation = input.translation?.trim() || null;

  if (input.kind === 'verse' && input.studyThreadEntryId) {
    const entry = first(
      await db
        .select({
          id: StudyThreadEntries.id,
          reference: StudyThreadEntries.scriptureReference,
          translation: StudyThreadEntries.scripturePassageTranslation,
        })
        .from(StudyThreadEntries)
        .where(
          and(
            eq(StudyThreadEntries.id, input.studyThreadEntryId),
            eq(StudyThreadEntries.userId, userId),
          ),
        )
        .limit(1),
    );
    if (!entry) return { error: 'Highlight not found' };
    scriptureReference = scriptureReference ?? entry.reference ?? null;
    /*
     * An engine item's null translation means "no particular wording" (see the engine's own
     * comment), and stamping its highlight must not quietly freeze it in the highlight's.
     */
    translation = translation ?? (input.origin === 'engine' ? null : entry.translation ?? null);
  }

  /*
   * A chapter item is about a whole chapter and nothing finer. The reference is canonicalised
   * ("Psalm 23" becomes "Psalms 23") so the source key, the node key and the prompt agree; a
   * verse or a partial range is refused with the reason, since that is a verse item's business.
   */
  if (input.kind === 'chapter') {
    const parts = scriptureReference ? chapterKeyPartsFromReference(scriptureReference) : null;
    if (!parts) return { error: 'A chapter review is about a whole chapter — name one, like John 3' };
    scriptureReference = chapterReferenceLabel(parts);
  }

  const sourceKey = reviewSourceKey({ ...input, noteId, secondaryNoteId, scriptureReference });
  if (!sourceKey) return { error: 'Not enough to review' };

  const existing = first(
    await db
      .select()
      .from(ReviewItems)
      .where(and(eq(ReviewItems.userId, userId), eq(ReviewItems.sourceKey, sourceKey)))
      .limit(1),
  ) as ReviewItemRow | undefined;

  if (existing) {
    // Adding something that was paused or archived is how the reader brings it back.
    if (existing.status !== 'active') {
      const revived = first(
        await db
          .update(ReviewItems)
          .set({ status: 'active', dueAt: firstDueAt(now), updatedAt: now })
          .where(eq(ReviewItems.id, existing.id))
          .returning(),
      ) as ReviewItemRow;
      return { item: revived, created: false };
    }
    return { item: existing, created: false };
  }

  const inserted = first(
    await db
      .insert(ReviewItems)
      .values({
        id: generateTimestampId('review'),
        userId,
        kind: input.kind,
        sourceKey,
        noteId,
        secondaryNoteId,
        studyThreadEntryId: input.studyThreadEntryId?.trim() || null,
        scriptureReference,
        translation,
        status: 'active',
        recallState: 'new',
        intervalDays: 1,
        dueAt: firstDueAtFor(input.kind, input.origin ?? 'user', now),
        successStreak: 0,
        reviewCount: 0,
        ladderStep: Number.isFinite(input.ladderStep) ? Math.max(0, Math.trunc(input.ladderStep!)) : 0,
        origin: input.origin ?? 'user',
        challengeId: input.challengeId ?? null,
        sourceLabel: input.sourceLabel?.trim() || null,
        sourceAt: input.sourceAt ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning(),
  ) as ReviewItemRow | undefined;

  if (!inserted) {
    // Lost a race against another device adding the same thing.
    const raced = first(
      await db
        .select()
        .from(ReviewItems)
        .where(and(eq(ReviewItems.userId, userId), eq(ReviewItems.sourceKey, sourceKey)))
        .limit(1),
    ) as ReviewItemRow | undefined;
    if (!raced) return { error: 'Could not add to Review' };
    return { item: raced, created: false };
  }

  return { item: inserted, created: true };
}

/**
 * Which of these items already have a `shown` event since `since`.
 *
 * The dock re-reads its sitting as it opens and when it runs dry, so the same question can be
 * composed several times in a day. `shown` is the denominator of every per-rung rate
 * (`review-ladder-health.ts`), and counting each re-read would sink every rate it divides.
 */
export async function itemsShownSince(userId: string, itemIds: string[], since: Date): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await db
    .select({ id: ReviewEvents.reviewItemId })
    .from(ReviewEvents)
    .where(
      and(
        eq(ReviewEvents.userId, userId),
        eq(ReviewEvents.action, 'shown'),
        gte(ReviewEvents.createdAt, since),
        inArray(ReviewEvents.reviewItemId, itemIds),
      ),
    );
  return new Set(rows.map((row) => row.id).filter((id): id is string => Boolean(id)));
}

export async function recordReviewEvent(
  userId: string,
  item: ReviewItemRow,
  action: ReviewEventAction,
  extra: {
    attempt?: string | null;
    previousIntervalDays?: number;
    nextIntervalDays?: number;
    /** The rung this event was about. Derived once by the caller, which already resolved it. */
    rungKey?: string | null;
    /** Which go this was, on a rung that allows more than one. Outcomes only. */
    attemptNumber?: number | null;
    /** Whether the rung was marked against an answer key rather than self-judged. */
    graded?: boolean | null;
  } = {},
  now: Date = new Date(),
): Promise<void> {
  await db.insert(ReviewEvents).values({
    id: generateTimestampId('revev'),
    userId,
    reviewItemId: item.id,
    noteId: item.noteId,
    action,
    attempt: extra.attempt?.trim() || null,
    rungKey: extra.rungKey ?? null,
    previousIntervalDays: extra.previousIntervalDays ?? null,
    nextIntervalDays: extra.nextIntervalDays ?? null,
    attemptNumber: extra.attemptNumber ?? null,
    graded: extra.graded ?? null,
    createdAt: now,
  });
}

export interface ReviewOutcomeResult {
  item: ReviewItemRow;
  nextReturnDays: number;
  /** This miss made the item a leech: the dock offers a step back rather than a fifth go. */
  leech: boolean;
  /** The same offer, for an item never once recalled. The card says it differently. */
  stalled: boolean;
}

/**
 * Has this item ever been recalled cleanly, once?
 *
 * Decides whether it is still on the learning steps. Two of the three answers are free: a live
 * streak means yes, and a row that has never been answered at all means no. A lapse also means
 * yes — a lapse is by definition something held and then lost.
 *
 * The query is the remaining case: an item answered before but not currently on a streak, where
 * the row alone cannot tell "held it once in March" from "has never once had it". Practice
 * passes are a different action and cannot answer this, which is the point of giving them one.
 */
async function itemHasCleanRecall(userId: string, item: ReviewItemRow): Promise<boolean> {
  if (item.successStreak > 0) return true;
  if ((item.lapseCount ?? 0) > 0) return true;
  if (item.reviewCount <= 0) return false;
  try {
    const rows = await db
      .select({ id: ReviewEvents.id })
      .from(ReviewEvents)
      .where(
        and(
          eq(ReviewEvents.userId, userId),
          eq(ReviewEvents.reviewItemId, item.id),
          eq(ReviewEvents.action, 'recalled'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  } catch (error) {
    /* An events table that is not there yet cannot prove a recall never happened, and treating
       a long-standing item as brand new would shorten its interval on the strength of a missing
       table. The old behaviour is the safe answer. */
    if (isReviewTableMissing(error)) return true;
    throw error;
  }
}

/**
 * Answer an item: reschedule it, log the answer, and feed the passive layer.
 *
 * The `recordNoteRecallEngaged` call is the one place these two systems touch. Review's own
 * schedule lives on this row; that call lengthens the *resurfacing* stability on
 * NoteFingerprints, so a note the reader is actively reviewing stops being offered as a
 * "worth another look" card on Home. Without it the two surfaces would compete over the same
 * note — one because it is due, the other because it looks neglected.
 */
export async function applyReviewOutcome(
  userId: string,
  item: ReviewItemRow,
  outcome: ReviewOutcome,
  attempt: string | null,
  now: Date = new Date(),
  /** The rung actually answered. Decides the weight of a recall and whether a miss can lapse. */
  rungKey: string | null = null,
  /**
   * How the answer was reached, for the log only — neither value touches the schedule, which
   * the caller has already folded into `outcome`.
   */
  answered: { attemptNumber?: number | null; graded?: boolean | null } = {},
): Promise<ReviewOutcomeResult> {
  const everRecalled = await itemHasCleanRecall(userId, item);
  const next = nextReviewAfter(
    outcome,
    {
      intervalDays: item.intervalDays,
      successStreak: item.successStreak,
      reviewCount: item.reviewCount,
      lastOutcome: (item.lastOutcome as ReviewOutcome | null) ?? null,
      lapseCount: item.lapseCount ?? 0,
      rungKey,
      everRecalled,
    },
    now,
  );

  /*
   * Where the ladder stands afterwards — climb on a clean recall, ease on a run of near-misses,
   * otherwise stay. One function rather than a conditional here, because the rule now has three
   * branches and the third (a graduating recall keeps its rung) is easy to lose sight of: an
   * item held for the first time has earned a longer interval, not a harder question.
   *
   * Nothing about the ease reaches the client. It is a change in how the reader is asked, made
   * from their answers — see `shouldEaseRung`.
   */
  const ease = shouldEaseRung({
    kind: item.kind,
    ladderStep: item.ladderStep,
    previousOutcome: (item.lastOutcome as ReviewOutcome | null) ?? null,
    previousRungKey: item.lastRungKey ?? null,
    outcome,
    rungKey,
    leech: next.leech,
  });
  const ladderStep = ladderStepAfterOutcome({
    kind: item.kind as ReviewItemKind,
    ladderStep: item.ladderStep,
    reviewCount: item.reviewCount,
    successStreak: item.successStreak,
    outcome,
    ease,
    learning: !everRecalled,
  });

  const updated = first(
    await db
      .update(ReviewItems)
      .set({
        intervalDays: next.intervalDays,
        dueAt: next.dueAt,
        successStreak: next.successStreak,
        reviewCount: next.reviewCount,
        recallState: next.recallState,
        lastOutcome: outcome,
        lastReviewedAt: now,
        ladderStep,
        lapseCount: next.lapseCount,
        lastRungKey: rungKey,
        updatedAt: now,
      })
      .where(and(eq(ReviewItems.id, item.id), eq(ReviewItems.userId, userId)))
      .returning(),
  ) as ReviewItemRow;

  await recordReviewEvent(userId, item, outcome, {
    attempt,
    previousIntervalDays: item.intervalDays,
    nextIntervalDays: next.intervalDays,
    // Already resolved just above for `lastRungKey`; the log keeps every asking, not the last.
    rungKey,
    attemptNumber: answered.attemptNumber ?? null,
    graded: answered.graded ?? null,
  }, now);

  // "Answered by N" — once per person, on their first finalized answer. A count, never who.
  if (item.churchExerciseId) {
    void countChurchAnswer(item).catch((error) => console.warn('[church-review] answered count', error));
  }

  if (outcome === 'recalled') {
    for (const id of [item.noteId, item.secondaryNoteId]) {
      if (id) await recordNoteRecallEngaged(userId, id);
    }
  }

  // Study Bible layer: what the reader just answered, and when it comes back. The mirror
  // columns exist so the engine can skip a node that is already scheduled without joining
  // this table; ReviewItems above stays the authority on the schedule itself.
  // Not for a child: Look back has no study graph, and these rows would outlive the notebook's deletion.
  if (!isChildReader(userId)) void recordReviewOutcomeNodes(userId, item, outcome, attempt, next, now);

  return {
    item: updated,
    nextReturnDays: next.intervalDays,
    leech: next.leech,
    stalled: next.stalled ?? false,
  };
}

/**
 * The way out for an item that has stopped working, at the reader's request: a different ask,
 * lapses forgiven.
 *
 * Refused unless the item has actually stopped working. Stepping back is not a general control —
 * the engine is not the reader's to tune — it is the one offer Review makes when its own asking
 * has failed. Two things count as failure: four lapses, and never having recalled it at all. The
 * second was missing, and it is the case where the offer matters most.
 */
export async function stepBackReviewItem(
  userId: string,
  item: ReviewItemRow,
  now: Date = new Date(),
): Promise<ReviewItemRow | null> {
  const stalled = reviewHasStalled({
    reviewCount: item.reviewCount,
    successStreak: item.successStreak,
    lapseCount: item.lapseCount,
    lastOutcome: item.lastOutcome as ReviewOutcome | null,
  });
  if ((item.lapseCount ?? 0) < REVIEW_LEECH_LAPSES && !stalled) return null;
  const back = stepBackRung({
    ladderStep: item.ladderStep,
    reviewCount: item.reviewCount,
    successStreak: item.successStreak,
    // Only read at the foot of the ladder, where the way out is sideways rather than down.
    kind: item.kind as ReviewItemKind,
  });
  return first(
    await db
      .update(ReviewItems)
      .set({ ...back, updatedAt: now })
      .where(and(eq(ReviewItems.id, item.id), eq(ReviewItems.userId, userId)))
      .returning(),
  ) as ReviewItemRow;
}

/**
 * The node(s) an answered item is about.
 *
 * Kind by kind, because a review item and a node are addressed differently: a `verse` item
 * carries a display reference that has to be expanded back into verses, a `highlight` item
 * may or may not have one, and a `connection` is two notes plus the link between them.
 */
async function recordReviewOutcomeNodes(
  userId: string,
  item: ReviewItemRow,
  outcome: ReviewOutcome,
  attempt: string | null,
  next: { dueAt: Date; recallState: RecallState },
  now: Date,
): Promise<void> {
  const mirror = { lastReviewedAt: now, nextReviewAt: next.dueAt, recallState: next.recallState };
  const touches: NodeTouch[] = [];

  /*
   * A chapter item was asked about the chapter, so the chapter node carries the mirror. Kept
   * out of the verse path below on purpose: that one expands a reference into verses and gives
   * the chapter above them a bare touch, which for a chapter-only reference would be thirty-six
   * verse touches about a question that named none of them.
   */
  const chapterParts = item.kind === 'chapter' && item.scriptureReference
    ? chapterKeyPartsFromReference(item.scriptureReference)
    : null;
  if (chapterParts) {
    touches.push({
      ...chapterTouch({
        chapter: chapterParts,
        signal: 'review',
        at: now,
        sourceLabel: REVIEWED_SOURCE,
        translation: item.translation,
      }),
      reviewMirror: mirror,
    });
  } else if (item.scriptureReference) {
    const { verses, chapters } = verseNodesForReference(item.scriptureReference);
    for (const touch of verseTouches({
      verses,
      chapters,
      signal: 'review',
      at: now,
      sourceLabel: REVIEWED_SOURCE,
      translation: item.translation,
    })) {
      // Only the verses carry the mirror; the chapter above them is not what was asked about.
      touches.push(touch.kind === 'verse' ? { ...touch, reviewMirror: mirror } : touch);
    }
  }

  if (item.kind === 'note' && item.noteId) {
    touches.push({
      ...noteTouch({ noteId: item.noteId, signal: 'review', at: now, sourceLabel: REVIEWED_SOURCE }),
      reviewMirror: mirror,
    });
  }

  await touchNodes(userId, touches);
}

export async function deferReviewItem(
  userId: string,
  item: ReviewItemRow,
  now: Date = new Date(),
): Promise<ReviewItemRow> {
  const { dueAt } = deferReview({ dueAt: item.dueAt }, now);
  const updated = first(
    await db
      .update(ReviewItems)
      .set({ dueAt, updatedAt: now })
      .where(and(eq(ReviewItems.id, item.id), eq(ReviewItems.userId, userId)))
      .returning(),
  ) as ReviewItemRow;
  await recordReviewEvent(userId, item, 'deferred', {}, now);
  return updated;
}

export async function setReviewItemStatus(
  userId: string,
  item: ReviewItemRow,
  status: ReviewItemStatus,
  now: Date = new Date(),
): Promise<ReviewItemRow> {
  // Coming back from a pause starts the clock again rather than arriving already overdue.
  const dueAt = status === 'active' && item.status !== 'active' ? firstDueAt(now) : item.dueAt;
  const updated = first(
    await db
      .update(ReviewItems)
      .set({ status, dueAt, updatedAt: now })
      .where(and(eq(ReviewItems.id, item.id), eq(ReviewItems.userId, userId)))
      .returning(),
  ) as ReviewItemRow;

  const action: ReviewEventAction =
    status === 'active' ? 'resumed' : status === 'paused' ? 'paused' : 'archived';
  await recordReviewEvent(userId, item, action, {}, now);
  return updated;
}

export interface ReviewRevealPayload {
  verseText?: string | null;
  /**
   * The gapped line and how many gaps it has — never the tokens, never the words.
   *
   * `VerseCloze` carries `tokens` (the whole verse) and `blanks[].word` (every answer), so
   * shipping it wholesale handed the client both. Withholding `verseText` beside that achieved
   * nothing: the passage was still in the payload, spelled differently.
   */
  /**
   * `bank` only at the gentlest tier (`VerseClozeSpec.wordBank`): the missing words and a few
   * wrong ones, shuffled, to place rather than type. It carries the answers on purpose — see
   * `buildClozeBank` — but never which gap each belongs in.
   */
  cloze?: { segments: string[]; blankLengths: number[]; bank?: string[] } | null;
  /** The ordering puzzle, without its answer key — see verse-ladder-exercises.ts. */
  sequence?: { phrases: string[] } | null;
  /**
   * The four references, without which one is right.
   *
   * `leading` / `trailing` say whether the quoted phrase actually has verse either side of it.
   * The card printed a trailing ellipsis unconditionally and never a leading one, so a phrase
   * deliberately starting at the third word read as the verse's opening, and one running to the
   * end claimed there was more. Optional, so a payload built before this still renders.
   */
  locate?: {
    phrase: string;
    options: string[];
    leading?: boolean;
    trailing?: boolean;
  } | null;
  /**
   * A note rung's options — the passages, notes or folders to pick between. Never which is right,
   * and never a line of the note: every note question is about what the note belongs to.
   */
  noteChoice?: { options: string[] } | null;
  /**
   * The four openings on "what comes after this?", and never the next verse's reference.
   *
   * Naming it would answer the question outright — the reader would only have to know that
   * Romans 1:8 follows Romans 1:7, which is arithmetic rather than memory.
   */
  next?: { options: string[] } | null;
  /**
   * The context-step rungs — which note cites this, which theme, who, which cross-reference.
   * Four options, and whether they are openings to trail off. Never which one is right.
   */
  choice?: { options: string[]; opening: boolean } | null;
  /** First letters of every word, and how many words. The verse itself is never sent. */
  /**
   * The line with some words on their first letter, and — below the top tier — the pieces either
   * side of each reduced word so they can be typed in place. Never `reduced`: that is the key.
   */
  initials?: {
    initials: string;
    wordCount: number;
    tier: number;
    segments?: { segments: string[]; blankLengths: number[]; letters: string[] } | null;
  } | null;
  /** How much of the verse is given before the reader writes the rest. `null` shown = nothing. */
  /** `words`: how many are left to write, below the top tier only — never which ones. */
  recall?: { shown: string | null; mode: string; words?: number } | null;
  /**
   * Where in the reader's Harvous this question came from — the line the row shows about its
   * provenance, and the highlight or thought it was built out of. For the result card, which
   * had none of it.
   */
  context?: {
    sourceLabel: string | null;
    sourceAt: string | null;
    annotation: ReviewItemAnnotation | null;
  } | null;
  /** How many words to name. Nothing about which. */
  keywords?: { count: number } | null;
  /** Two openings from the same chapter; which comes first stays here. */
  before?: { options: string[] } | null;
  /**
   * The altered verse, and nothing else.
   *
   * `alteredIndex`, `original` and `substitute` stay on the server — a puzzle whose answer is in
   * the page is a puzzle with the answer written on the back, and here it would also mean the
   * client holding a record of exactly which word was falsified.
   */
  altered?: { tokens: string[] } | null;
  /** A church's matching question: both columns, shuffled. Never which goes with which. */
  match?: { left: string[]; right: string[] } | null;
}

/**
 * The reader's own references, as distractors for the locate rung.
 *
 * Their passages rather than a canned list: telling Romans 8 from Ephesians 2 is a real
 * distinction when you have worked in both, and a stranger reference is not a distractor at
 * all. Falls back to well-known references inside `buildVerseLocate` when the layer is thin.
 */
export async function listUserVerseReferences(userId: string, exclude: string): Promise<string[]> {
  try {
    const rows = await db
      .select({ nodeKey: UserNodeStates.nodeKey, label: UserNodeStates.label })
      .from(UserNodeStates)
      .where(
        and(
          eq(UserNodeStates.userId, userId),
          eq(UserNodeStates.nodeKind, 'verse'),
          eq(UserNodeStates.status, 'active'),
        ),
      )
      .orderBy(desc(UserNodeStates.lastSeenAt))
      .limit(40);
    const excluded = exclude.trim().toLowerCase();
    return rows
      .map((row) => row.label?.trim() ?? '')
      .filter((label) => label && label.toLowerCase() !== excluded);
  } catch {
    return [];
  }
}

/**
 * What a verse can be asked, with the material behind each answer.
 *
 * The pure `VerseMaterial` carries counts and decides which family member a step resolves to;
 * this carries the labels and texts the builders need. One load per verse per request, cached by
 * reference inside a view build so ten rows on one passage cost one probe.
 *
 * Bounded on purpose: at most three cross-reference texts are fetched, and the reader's *other*
 * verses — the distractor source — are sampled, not enumerated.
 */
interface VerseKnowledgeMaterial extends VerseMaterial {
  reference: string;
  /** Curated topics at or above the relevance floor, as display labels. */
  themes: string[];
  /** Every topic on the verse at any relevance — barred as a distractor. */
  allThemeLabels: string[];
  people: string[];
  /** Places the index names at this verse, normalised, barred labels included. */
  places: string[];
  /**
   * Every cross-reference the index carries for this verse, as references ("John 15:4",
   * "Romans 8:28-30"), highest-voted first. What `verse.crossref` asks with — no text to fetch.
   */
  crossRefReferences: string[];
  /** How many targets clear the vote floor at all, for the framing line. Capped by the query. */
  crossRefTotal: number;
  /** Distinguishing labels of the reader's notes that cite this verse. */
  citingNoteLabels: string[];
  /** The verse's own text, stripped, so the text-keyed gates can count its words once. */
  text: string;
  /** The span the reader marked on this verse, floored and verified against the text. */
  markedSpan: string | null;
  /** Verse numbers of this verse's chapter the reader highlighted or cited. */
  engagedNumbers: number[];
}

const EMPTY_VERSE_MATERIAL: VerseKnowledgeMaterial = {
  reference: '',
  citedInNotes: 0,
  themeCount: 0,
  personCount: 0,
  placeCount: 0,
  crossRefCount: 0,
  themes: [],
  allThemeLabels: [],
  people: [],
  places: [],
  crossRefReferences: [],
  crossRefTotal: 0,
  citingNoteLabels: [],
  text: '',
  markedSpan: null,
  readerSpanWords: 0,
  engagedNumbers: [],
  nextEngaged: false,
  beforePartners: 0,
};

/**
 * One material load per passage per request, instead of four.
 *
 * Recording a single answer used to load the same verse's material four times over: once to
 * resolve which rung was asked, once to mark it, once to fetch the verse it withheld, and once
 * more to build the row that comes back. Measured against a real account, that was 2.9 seconds
 * for one tap, on a database whose round-trip floor is 82ms — the work was not expensive, there
 * was just four times too much of it.
 *
 * A short time-to-live rather than a request scope, because the four callers are separate
 * exported functions with no shared context to hang one on, and threading a material object
 * through every signature would put the burden of not double-loading on every future caller.
 * The window is a couple of seconds: long enough to span one request's passes, far too short to
 * serve a reader a stale answer to a later one.
 *
 * **Safe against the drift this file warns about elsewhere.** The reveal, the grader and the
 * truth must resolve the same rung from the same material; sharing one load makes them agree by
 * construction rather than by coincidence. The risk of a cache here is staleness, not
 * disagreement — and a highlight added two seconds ago changing which rung is offered on the
 * next question is not a defect anyone can observe.
 */
const MATERIAL_TTL_MS = 3000;
/** Bounded so a long-lived process cannot accumulate one entry per passage ever asked about. */
const MATERIAL_CACHE_MAX = 200;

const materialMemo = new Map<string, { at: number; value: Promise<unknown> }>();

function memoisedMaterial<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = materialMemo.get(key);
  if (hit && now - hit.at < MATERIAL_TTL_MS) return hit.value as Promise<T>;

  const value = load();
  materialMemo.set(key, { at: now, value });
  // A failed load must not be served for the rest of the window.
  void value.catch(() => materialMemo.delete(key));

  if (materialMemo.size > MATERIAL_CACHE_MAX) {
    for (const [k, entry] of materialMemo) {
      if (now - entry.at >= MATERIAL_TTL_MS) materialMemo.delete(k);
    }
    // Still over after dropping the expired: evict oldest-first until it fits.
    while (materialMemo.size > MATERIAL_CACHE_MAX) {
      const oldest = materialMemo.keys().next().value;
      if (oldest === undefined) break;
      materialMemo.delete(oldest);
    }
  }
  return value;
}

async function loadVerseMaterial(
  userId: string,
  reference: string | null,
  translation: string,
): Promise<VerseKnowledgeMaterial> {
  return memoisedMaterial(`${userId}:verse:${reference ?? ''}:${translation}`, () =>
    loadVerseMaterialUncached(userId, reference, translation),
  );
}

async function loadChapterMaterial(
  userId: string,
  reference: string | null,
  translation: string,
): Promise<ChapterKnowledgeMaterial> {
  return memoisedMaterial(`${userId}:chapter:${reference ?? ''}:${translation}`, () =>
    loadChapterMaterialUncached(userId, reference, translation),
  );
}

async function loadVerseMaterialUncached(
  userId: string,
  reference: string | null,
  translation: string,
): Promise<VerseKnowledgeMaterial> {
  const ref = reference?.trim();
  if (!ref) return EMPTY_VERSE_MATERIAL;
  const at = lastVerseOf(ref);
  if (!at) return { ...EMPTY_VERSE_MATERIAL, reference: ref };

  const [knowledge, citing, ownHtml, rivals, readerSpan, rungPrefs, engagedNumbers] = await Promise.all([
    getKnowledgeForReference(at.book, at.chapter, at.verse, {
      minRelevance: 0,
      minVotes: CROSSREF_MIN_VOTES,
      // Wide enough that "cross-referenced N times" is a count and not a cap.
      crossRefLimit: 40,
      themeLimit: 16,
    }).catch(() => null),
    loadNotesCitingVerse(userId, at),
    fetchVerseText(ref, translation),
    listUserVerseReferences(userId, ref),
    // What the reader marked on this verse, for the rung that asks them to find it again.
    loadReaderSpan(userId, ref).catch(() => null),
    loadRungPreferences(userId),
    // Which verses beside this one are the reader's own, for the next/before rungs.
    loadEngagedVerseNumbersInChapter(userId, at).catch(() => [] as number[]),
  ]);
  const text = ownHtml ? stripHtml(ownHtml) : '';
  const markedSpan = readerSpanFragment(readerSpan, text);
  const next = nextVerseAddress(ref);

  const themesAbove = (knowledge?.themes ?? []).filter(
    (t) => t.relevance >= VERSE_THEME_MIN_RELEVANCE,
  );
  const label = (t: { label: string }) => curatedTopicLabelForDisplay(t.label);

  /*
   * The cross-references as references, for `verse.crossref`. Within one chapter only: a target
   * spanning chapters is a passage to read rather than a place to name, and the label for it
   * would be the longest option on the card by some way, which is its own giveaway.
   */
  const crossRefReferences = (knowledge?.crossReferences ?? [])
    .filter((c) => c.chapterStart === c.chapterEnd)
    .map((c) =>
      normalizeScriptureReference(
        c.verseEnd > c.verseStart
          ? `${c.book} ${c.chapterStart}:${c.verseStart}-${c.verseEnd}`
          : `${c.book} ${c.chapterStart}:${c.verseStart}`,
      ),
    );
  return {
    reference: ref,
    citedInNotes: citing.length,
    themeCount: themesAbove.length,
    personCount: knowledge?.people.length ?? 0,
    // The count is of places that can actually be asked, so a verse naming only "the earth"
    // never resolves to a place rung the builder would then refuse.
    placeCount: askablePlaces((knowledge?.places ?? []).map((place) => place.name)).length,
    // The count decides whether the rung is offered at all; it is the references the rung asks with.
    crossRefCount: crossRefReferences.length,
    themes: themesAbove.map(label),
    allThemeLabels: (knowledge?.themes ?? []).map(label),
    people: (knowledge?.people ?? []).map((p) => p.name),
    places: (knowledge?.places ?? []).map((place) => place.name),
    crossRefReferences,
    crossRefTotal: knowledge?.crossReferences.length ?? 0,
    citingNoteLabels: citing,
    text,
    locateRivals: rivals.length,
    contentWordCount: contentWords(text).length,
    readerSpanWords: markedSpan ? markedSpan.split(' ').filter(Boolean).length : 0,
    markedSpan,
    engagedNumbers,
    // "What follows" only when what follows is theirs too — inside the range they marked, say.
    nextEngaged: Boolean(
      next && next.book === at.book && next.chapter === at.chapter && engagedNumbers.includes(next.verse),
    ),
    beforePartners: verseBeforePartners(at.verse, engagedNumbers).length,
    // Keyed by the reference as the item stores it, which is what the dislike was joined to.
    ...rungPrefs(passageDislikeSubjectKey(ref)),
  };
}

/**
 * The reader's own notes that cite a passage — a verse, or a whole chapter — by either join: a
 * metadata row on the note itself, or a pill pointing at a scripture child note.
 *
 * Two round trips. It was four, one after another: the citations, the pills pointing at them, the
 * notes, then the labels. The pill hop and the ownership check are one query now, the pill hop as
 * a subquery. The first read is by passage across every account — a scripture child can be
 * shared — and `ScriptureMetadata_passageIndex` is what keeps it a lookup rather than a scan.
 */
async function loadNoteIdsCitingPassage(
  userId: string,
  at: { book: string; chapter: number; verse?: number },
): Promise<string[]> {
  const meta = await db
    .select({ noteId: ScriptureMetadata.noteId })
    .from(ScriptureMetadata)
    .where(
      and(
        eq(ScriptureMetadata.book, at.book),
        eq(ScriptureMetadata.chapter, at.chapter),
        /*
         * Containment, not equality: a note citing "John 15:5-7" cites John 15:6. A range that
         * runs on into a later chapter (`chapterEnd`) covers everything from its start verse.
         * Still a lookup on the passage index — book and chapter lead it.
         */
        at.verse !== undefined
          ? and(
              lte(ScriptureMetadata.verse, at.verse),
              sql`(coalesce(${ScriptureMetadata.verseEnd}, ${ScriptureMetadata.verse}) >= ${at.verse} or coalesce(${ScriptureMetadata.chapterEnd}, ${ScriptureMetadata.chapter}) > ${ScriptureMetadata.chapter})`,
            )
          : undefined,
      ),
    );
  if (!meta.length) return [];
  const scriptureNoteIds = [...new Set(meta.map((m) => m.noteId))];
  const owned = await db
    .select({ id: Notes.id })
    .from(Notes)
    .where(
      and(
        eq(Notes.userId, userId),
        or(
          inArray(Notes.id, scriptureNoteIds),
          inArray(
            Notes.id,
            db
              .select({ noteId: NoteScriptureReferences.noteId })
              .from(NoteScriptureReferences)
              .where(inArray(NoteScriptureReferences.scriptureNoteId, scriptureNoteIds)),
          ),
        ),
        ne(Notes.noteType, 'scripture'),
        ownNotesWhere(userId),
      ),
    );
  return owned.map((row) => row.id);
}

/** Distinguishing labels of the reader's notes that cite this verse, via either join. */
async function loadNotesCitingVerse(
  userId: string,
  at: { book: string; chapter: number; verse: number },
): Promise<string[]> {
  const owned = await loadNoteIdsCitingPassage(userId, at);
  if (!owned.length) return [];
  const labels = await loadNoteSubjectLabels(userId, owned);
  const out = new Set<string>();
  for (const { label, distinguishing } of labels.values()) if (distinguishing) out.add(label);
  return [...out];
}

/**
 * The context-step rungs, built once for both the question and the marking.
 *
 * `acceptable` is what the grader marks against; `exercise.options` is all the client ever sees.
 * Distractors are the reader's own study first — themes and people from passages they have
 * cited — and the wider index only when that runs short, because an option someone has never
 * met is noise rather than a distractor.
 */
async function buildVerseContextFor(
  userId: string,
  item: ReviewItemRow,
  translation: string,
  rungKey: ReviewPromptKey,
  material: VerseKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): Promise<{ exercise: ChoiceExercise; acceptable: string[] } | null> {
  if (!item.scriptureReference) return null;

  if (rungKey === 'verse.connect') {
    if (!material.citingNoteLabels.length) return null;
    const pool = (await loadNoteLabelPool(userId)).distinguishing.filter(
      (label) => !material.citingNoteLabels.includes(label),
    );
    const exercise = buildNoteChoice({ acceptable: material.citingNoteLabels, poolLabels: pool, seed, tier });
    return exercise ? { exercise, acceptable: material.citingNoteLabels } : null;
  }

  // The reader's other passages, sampled, for distractors that are things they have met.
  const otherRefs = (await listUserVerseReferences(userId, item.scriptureReference)).slice(0, 5);
  const others = await Promise.all(
    otherRefs.map(async (ref) => {
      const at = lastVerseOf(ref);
      if (!at) return null;
      const k = await getKnowledgeForReference(at.book, at.chapter, at.verse, {
        minRelevance: VERSE_THEME_MIN_RELEVANCE,
        themeLimit: 6,
        crossRefLimit: 0,
      }).catch(() => null);
      return k
        ? {
            ref,
            themes: k.themes.map((t) => curatedTopicLabelForDisplay(t.label)),
            people: k.people.map((p) => p.name),
            places: k.places.map((place) => place.name),
          }
        : null;
    }),
  );

  if (rungKey === 'verse.theme') {
    if (!material.themes.length) return null;
    const pool = others.flatMap((o) => o?.themes ?? []);
    const fallback = await sampleTopicLabels(seed);
    const exercise = buildVerseTheme({
      answers: material.themes,
      onVerse: material.allThemeLabels,
      pool,
      fallbackPool: fallback,
      seed,
      tier,
    });
    return exercise ? { exercise, acceptable: material.themes } : null;
  }

  if (rungKey === 'verse.person') {
    if (!material.people.length) return null;
    const pool = others.flatMap((o) => o?.people ?? []);
    const fallback = await samplePeopleNames(seed);
    const exercise = buildVersePerson({
      answers: material.people,
      onVerse: material.people,
      pool,
      fallbackPool: fallback,
      seed,
      tier,
    });
    return exercise ? { exercise, acceptable: material.people } : null;
  }

  if (rungKey === 'verse.place') {
    /*
     * `answers` is the askable set and `onVerse` is every place the index names here, barred
     * labels included — so "the earth" is never the answer, and never a wrong answer either.
     */
    const answers = askablePlaces(material.places);
    if (!answers.length) return null;
    const pool = others.flatMap((o) => o?.places ?? []);
    const fallback = await samplePlaceNames(seed);
    const exercise = buildVersePlace({
      answers,
      onVerse: material.places,
      pool,
      fallbackPool: fallback,
      seed,
      tier,
    });
    return exercise ? { exercise, acceptable: answers } : null;
  }

  if (rungKey === 'verse.crossref') {
    /*
     * Asked with references. Any of the verse's cross-references is right; all are barred as
     * distractors, and the reader's own passages from the same book come first, so the book
     * never tells which option is the answer. See `buildVerseCrossref`.
     */
    const answers = material.crossRefReferences;
    if (!answers.length) return null;
    const own = (await listUserVerseReferences(userId, item.scriptureReference)).map((ref) =>
      normalizeScriptureReference(ref),
    );
    const { close, rest } = partitionByBook(answers, own);
    const exercise = buildVerseCrossref({
      answers,
      verse: normalizeScriptureReference(item.scriptureReference),
      pool: close,
      fallbackPool: rest,
      seed,
      tier,
    });
    return exercise ? { exercise, acceptable: answers } : null;
  }

  return null;
}

/** A dozen topics from the index, offset by seed so the fallback is not the same dozen every time. */
async function sampleTopicLabels(seed: string): Promise<string[]> {
  const rows = await db
    .select({ label: ScriptureTopics.label })
    .from(ScriptureTopics)
    .orderBy(ScriptureTopics.id)
    .limit(12)
    .offset(hashSeed(seed) % 6000)
    .catch(() => []);
  return rows.map((r) => curatedTopicLabelForDisplay(r.label));
}

async function samplePeopleNames(seed: string): Promise<string[]> {
  const rows = await db
    .select({ name: BiblePeople.name })
    .from(BiblePeople)
    .orderBy(BiblePeople.id)
    .limit(12)
    .offset(hashSeed(seed) % 3000)
    .catch(() => []);
  return rows.map((r) => r.name);
}

async function samplePlaceNames(seed: string): Promise<string[]> {
  const rows = await db
    .select({ name: BiblePlaces.name })
    .from(BiblePlaces)
    .orderBy(BiblePlaces.id)
    .limit(12)
    .offset(hashSeed(seed) % 1200)
    .catch(() => []);
  return askablePlaces(rows.map((r) => normalizePlaceName(r.name)));
}

const VERSE_CONTEXT_KEYS = new Set<ReviewPromptKey>([
  'verse.connect',
  'verse.theme',
  'verse.person',
  'verse.place',
  'verse.crossref',
]);

/**
 * The "one word has been changed" rung, built once for both the question and the marking.
 *
 * Neighbours supply the substitute, so an altered verse reads like the passage around it rather
 * than like a word picked out of a dictionary. Returns null freely: a verse with nothing safe to
 * change is common, and the rung falls through the way `verse.next` does at the end of a book.
 */
async function buildVerseAlteredFor(
  item: ReviewItemRow,
  translation: string,
): Promise<VerseAlteredExercise | null> {
  if (!item.scriptureReference) return null;

  const html = await fetchVerseText(item.scriptureReference, translation);
  if (!html) return null;

  const neighbours = neighbourVerseAddresses(item.scriptureReference, VERSE_ALTERED_NEIGHBOURS);
  const texts = await Promise.all(
    neighbours.map((address) => fetchVerseText(formatVerseAddress(address), translation)),
  );

  return buildVerseAltered({
    text: stripHtml(html),
    candidateTexts: texts.filter(Boolean).map((candidate) => stripHtml(candidate)),
    seed: reviewSeed(item),
  });
}

/** A wide net, because most candidate words are barred by one list or another. */
const VERSE_ALTERED_NEIGHBOURS = 8;

/**
 * The verse itself, for after an answer on a rung that withheld it.
 *
 * `verse.sequence` and `verse.locate` both hide the text — one because the words are the
 * puzzle, the other because they name the reference. That is right while the question stands,
 * and wrong the moment it is answered: the reader is left holding four shuffled phrases and no
 * verse, which is the one thing they came to review. Returns null for rungs that showed it all
 * along, so the client has nothing extra to render.
 */
export async function verseTruthFor(item: ReviewItemRow, userId: string): Promise<string | null> {
  if (item.kind !== 'verse' || !item.scriptureReference) return null;
  /*
   * `userId` was optional and is not any more. Its one caller always passed it, and the optional
   * form meant this could resolve a rung with no material at all — a different rung from the one
   * the reader was asked. The truth owed is the wording of the question that was actually put.
   */
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  const material = await loadVerseMaterial(userId, item.scriptureReference, translation);
  const rung = verseRungFor(item.ladderStep, reviewSeed(item), material);
  // `verse.altered` most of all: leaving someone with a falsified line and no correction is the
  // one ending this rung must never have.
  const withheld = new Set<ReviewPromptKey>([
    'verse.recognize',
    'verse.recall',
    'verse.sequence',
    'verse.locate',
    'verse.book',
    'verse.altered',
    'verse.rebuild',
    'verse.initials',
    'verse.keywords',
    'verse.before',
    'verse.marked',
  ]);
  if (!withheld.has(rung.key)) return null;
  const html = await fetchVerseText(item.scriptureReference, translation);
  return html || null;
}

/**
 * The "what comes after this?" rung, built once for both the question and the marking.
 *
 * Over-fetches neighbours: a verse whose text is missing from the cache contributes no option,
 * and three distractors is the difference between a question and a coin toss.
 */
async function buildVerseNextFor(
  item: ReviewItemRow,
  translation: string,
  tier: ReviewTier,
): Promise<VerseNextExercise | null> {
  if (!item.scriptureReference) return null;

  const next = nextVerseAddress(item.scriptureReference);
  // The end of a book, or a reference the canon map does not recognise. Neither is askable.
  if (!next) return null;

  const answerHtml = await fetchVerseText(formatVerseAddress(next), translation);
  if (!answerHtml) return null;

  const neighbours = neighbourVerseAddresses(item.scriptureReference, VERSE_NEXT_NEIGHBOURS);
  const texts = await Promise.all(
    neighbours.map((address) => fetchVerseText(formatVerseAddress(address), translation)),
  );

  return buildVerseNext({
    answerText: stripHtml(answerHtml),
    neighbourTexts: texts.filter(Boolean).map((html) => stripHtml(html)),
    seed: reviewSeed(item),
    tier,
  });
}

/**
 * The recognition rung's options: this verse's opening against others the reader has cited.
 *
 * Their own passages only, so the choice is between things they have actually studied. Split by
 * book so the tier can choose: openings from other books first while the verse is new (plainly
 * not this one), the same book's first once it is held.
 */
async function buildVerseRecognizeFor(
  userId: string,
  item: ReviewItemRow,
  text: string,
  translation: string,
  tier: ReviewTier,
): Promise<VerseNextExercise | null> {
  if (!item.scriptureReference) return null;
  const others = (await listUserVerseReferences(userId, item.scriptureReference)).slice(0, 5);
  const texts = await Promise.all(others.map((reference) => fetchVerseText(reference, translation)));
  const { close } = partitionByBook([item.scriptureReference], others);
  const sameBook = new Set(close);
  const near: string[] = [];
  const far: string[] = [];
  others.forEach((reference, index) => {
    const html = texts[index];
    if (html) (sameBook.has(reference) ? near : far).push(stripHtml(html));
  });
  return buildVerseRecognize({
    answerText: text,
    poolTexts: near,
    farTexts: far,
    seed: reviewSeed(item),
    tier,
  });
}

/**
 * "Which comes first": this verse against another the reader engaged with in the same chapter,
 * never adjacent. Seeded so the reveal and the grader pick the same partner.
 */
async function buildVerseBeforeFor(
  item: ReviewItemRow,
  text: string,
  seed: string,
  translation: string,
  engagedNumbers: readonly number[],
) {
  if (!item.scriptureReference) return null;
  const at = lastVerseOf(item.scriptureReference);
  if (!at) return null;
  // The same list the probe counted, so a rung the list promised is one this can build.
  const partners = verseBeforePartners(at.verse, engagedNumbers);
  if (!partners.length) return null;
  const partner = partners[seededIndex(seed, partners.length)];
  const html = await fetchVerseText(formatVerseAddress({ ...at, verse: partner }), translation);
  if (!html) return null;
  return buildVerseBefore({
    verse: { number: at.verse, text },
    other: { number: partner, text: stripHtml(html) },
    seed,
  });
}

/**
 * The verses "which comes first" may set beside this one: verses of the same chapter the reader
 * engaged with (highlighted or cited), at least two away. Adjacent would make it a question about
 * a digit; a verse they never touched would make it a question about a neighbour, not their study.
 */
function verseBeforePartners(verse: number, engagedNumbers: readonly number[]): number[] {
  return [...new Set(engagedNumbers)].filter((n) => Math.abs(n - verse) >= 2).sort((a, b) => a - b);
}

/**
 * "Pick the words you marked in this verse." One builder for the question and the marking.
 *
 * Neighbours are fetched only as a top-up: a short verse cannot always spare four windows of
 * the span's length that do not overlap it, and three distractors is the difference between a
 * question and a coin toss.
 */
async function buildVerseMarkedFor(
  item: ReviewItemRow,
  material: VerseKnowledgeMaterial,
  seed: string,
  translation: string,
  tier: ReviewTier,
): Promise<ChoiceExercise | null> {
  if (!item.scriptureReference || !material.markedSpan) return null;
  const neighbours = neighbourVerseAddresses(item.scriptureReference, VERSE_MARKED_NEIGHBOURS);
  const texts = await Promise.all(
    neighbours.map((address) => fetchVerseText(formatVerseAddress(address), translation)),
  );
  return buildVerseMarked({
    verseText: material.text,
    neighbourTexts: texts.filter(Boolean).map((html) => stripHtml(html)),
    span: material.markedSpan,
    seed,
    tier,
  });
}

/** Enough neighbours that a short verse still fills four options. */
const VERSE_MARKED_NEIGHBOURS = 4;

/**
 * The tier an item is asked at, from the item as it stands *before* the answer lands.
 *
 * One function for the prompt, the reveal, the grader and the truth, because all four must agree
 * on how hard the question was — a choice built with three options and marked against four is a
 * reader marked wrong for a question they were never asked. The outcome route grades before the
 * streak moves, so reading it here is reading the question as it was put.
 */
function askedTier(
  pass: number,
  item: { recallState?: string | null; successStreak?: number | null; reviewCount?: number | null },
): ReviewTier {
  return reviewTierFor(reviewTierInput(pass, item));
}

/**
 * "Which passage is this from?" — one builder for the question and the marking.
 *
 * The reader's same-book passages are the look-alikes and their other books the far side; the
 * tier decides which is drawn first. `readerPhrase` only moves the quoted stem, never the options,
 * so the grader can leave it out.
 */
async function buildVerseLocateFor(
  userId: string,
  item: ReviewItemRow,
  text: string,
  seed: string,
  tier: ReviewTier,
  readerPhrase: string | null = null,
) {
  if (!item.scriptureReference) return null;
  const pool = await listUserVerseReferences(userId, item.scriptureReference);
  const { close, rest } = partitionByBook([item.scriptureReference], pool);
  return buildVerseLocate(item.scriptureReference, text, close, seed, readerPhrase, undefined, {
    tier,
    farReferences: rest,
  });
}

/** "Which book is this from?" — one builder for the question and the marking. */
async function buildVerseBookFor(userId: string, item: ReviewItemRow, seed: string, tier: ReviewTier) {
  if (!item.scriptureReference) return null;
  return buildVerseBook({
    book: lastVerseOf(item.scriptureReference)?.book ?? '',
    poolBooks: booksOf(await listUserVerseReferences(userId, item.scriptureReference)),
    seed,
    tier,
  });
}

/** The books behind a list of references, deduplicated, for the book rung's pool. */
function booksOf(references: readonly string[]): string[] {
  const out = new Set<string>();
  for (const ref of references) {
    const at = lastVerseOf(ref);
    if (at) out.add(at.book);
  }
  return [...out];
}

/**
 * Every span the reader marked that takes in this passage, longest first, for the reveal, which
 * builds one item at a time.
 *
 * Prefix-matched on the chapter and filtered by containment: a verse inside a range the reader
 * marked in one drag is a verse they marked. Longest first, because a reader who marked "hate the
 * light" and later the whole sentence around it has told us which one carries the thought. Whether
 * a span *fits* — and which part of a range falls inside this verse — is decided at the point of
 * use by `readerSpanFragment`, since only there is the translation known.
 */
async function loadReaderSpan(userId: string, reference: string): Promise<string[]> {
  const ref = reference.trim();
  const at = lastVerseOf(ref);
  if (!at) return [];
  const marks = await db
    .select({
      reference: StudyThreadEntries.scriptureReference,
      excerpt: StudyThreadEntries.scripturePassageExcerpt,
    })
    .from(StudyThreadEntries)
    .where(
      and(
        eq(StudyThreadEntries.userId, userId),
        isNull(StudyThreadEntries.parentNoteId),
        or(
          eq(StudyThreadEntries.scriptureReference, ref),
          like(StudyThreadEntries.scriptureReference, `${at.book} ${at.chapter}:%`),
        ),
      ),
    );
  return marksCoveringReference(marks, ref);
}

/* The book rung's stem is `verseLocateStem`, imported — it used to be a second copy of it here,
   which is how the two rungs could drift into quoting the same verse differently. */

// ─── The chapter rungs ────────────────────────────────────────────────────────

/**
 * What a chapter can be asked, with the material behind each answer.
 *
 * The chapter twin of `VerseKnowledgeMaterial`: the pure `ChapterMaterial` counts decide which
 * family member a step resolves to, and this carries the verses and names the builders need.
 * One load per chapter per request, cached inside a view build.
 */
interface ChapterKnowledgeMaterial extends ChapterMaterial {
  reference: string;
  book: string;
  chapter: number;
  translation: string;
  verses: ChapterVerse[];
  /** Verse numbers the reader highlighted in this chapter, in the Bible reader. */
  highlightedNumbers: number[];
  /**
   * Verse numbers the reader engaged with here: highlighted, or cited in a note. The only verses
   * a verse-level chapter rung may ask about.
   */
  engagedNumbers: number[];
  /** Everyone the index places in the chapter, barred names included (they bar distractors). */
  people: string[];
  /** Everywhere it names in the chapter, barred labels included (they bar distractors). */
  places: string[];
  /** How many of the reader's notes cite any verse in this chapter. For the framing line only. */
  citedInNotes: number;
  /**
   * When the reader last actually read this chapter, glances excluded. Null if never.
   *
   * From `ReadingEvents` rather than from the node's `lastSeenAt`, which is the last touch of
   * *any* kind — answering a review about a chapter bumps it, and "you read this today" is then
   * the app describing its own question back to the reader as if it were their reading.
   */
  lastReadAt: Date | null;
}

const EMPTY_CHAPTER_MATERIAL: ChapterKnowledgeMaterial = {
  reference: '',
  book: '',
  chapter: 0,
  // A sentinel on an empty object, not a resolution — see `askedTranslation`.
  translation: '',
  verses: [],
  highlightedNumbers: [],
  engagedNumbers: [],
  people: [],
  places: [],
  citedInNotes: 0,
  lastReadAt: null,
  verseCount: 0,
  finishCandidates: 0,
  engagedCount: 0,
  personCount: 0,
  placeCount: 0,
  highlightCount: 0,
  markedAnswerable: 0,
};

/**
 * How many of the reader's own notes cite any verse in this chapter.
 *
 * The chapter twin of `loadNotesCitingVerse`, and it counts rather than naming: the count is
 * only ever a framing line ("Cited in 3 of your notes"), and no chapter rung asks which note,
 * so there is nothing here to leak. One query against the citation index rather than one per
 * verse — a chapter has up to a hundred and seventy-six of them.
 */
async function countNotesCitingChapter(
  userId: string,
  parts: { book: string; chapter: number },
): Promise<number> {
  try {
    return (await loadNoteIdsCitingPassage(userId, parts)).length;
  } catch {
    return 0;
  }
}

/** When this chapter was last read for long enough to count. Glances are not reading. */
async function loadLastReadAt(
  userId: string,
  parts: { book: string; chapter: number },
): Promise<Date | null> {
  try {
    const row = first(
      await db
        .select({ createdAt: ReadingEvents.createdAt })
        .from(ReadingEvents)
        .where(
          and(
            eq(ReadingEvents.userId, userId),
            eq(ReadingEvents.book, parts.book),
            eq(ReadingEvents.chapter, parts.chapter),
            // The buckets that count as having read it — a glance is not reading.
            inArray(
              ReadingEvents.dwellBucket,
              READING_DWELL_BUCKETS.filter((bucket) => readingDwellCountsAsRead(bucket)),
            ),
          ),
        )
        .orderBy(desc(ReadingEvents.createdAt))
        .limit(1),
    );
    return row?.createdAt ? new Date(row.createdAt) : null;
  } catch {
    return null;
  }
}

/** The verse numbers of the reader's own highlights within one chapter. */
async function loadReaderHighlightsInChapter(
  userId: string,
  parts: { book: string; chapter: number },
): Promise<number[]> {
  const rows = await db
    .select({ reference: StudyThreadEntries.scriptureReference })
    .from(StudyThreadEntries)
    .where(
      and(
        eq(StudyThreadEntries.userId, userId),
        isNull(StudyThreadEntries.parentNoteId),
        sql`${StudyThreadEntries.scriptureReference} LIKE ${`${parts.book} ${parts.chapter}:%`}`,
      ),
    )
    .catch(() => []);
  const numbers = new Set<number>();
  for (const row of rows) {
    if (!row.reference) continue;
    for (const verse of verseNodesForReference(row.reference).verses) {
      if (verse.book === parts.book && verse.chapter === parts.chapter) numbers.add(verse.verse);
    }
  }
  return [...numbers].sort((a, b) => a - b);
}

/**
 * The verse numbers of one chapter the reader cited in a note, by either join — a metadata row on
 * the note itself, or a pill pointing at a scripture child note. The citation twin of
 * `loadReaderHighlightsInChapter`.
 *
 * A citation spanning more than `VERSE_NODE_CAP` verses — "John 3" written as a whole chapter —
 * singles out nothing, so it engages no verse; the chapter node carries that signal, as it does
 * for highlights.
 */
async function loadCitedVerseNumbersInChapter(
  userId: string,
  parts: { book: string; chapter: number },
): Promise<number[]> {
  try {
    const meta = await db
      .select({
        noteId: ScriptureMetadata.noteId,
        verse: ScriptureMetadata.verse,
        verseEnd: ScriptureMetadata.verseEnd,
        chapterEnd: ScriptureMetadata.chapterEnd,
      })
      .from(ScriptureMetadata)
      .where(and(eq(ScriptureMetadata.book, parts.book), eq(ScriptureMetadata.chapter, parts.chapter)));
    if (!meta.length) return [];
    const ids = [...new Set(meta.map((m) => m.noteId))];
    const [direct, viaPill] = await Promise.all([
      db
        .select({ id: Notes.id })
        .from(Notes)
        .where(
          and(
            eq(Notes.userId, userId),
            inArray(Notes.id, ids),
            ne(Notes.noteType, 'scripture'),
            ownNotesWhere(userId),
          ),
        ),
      db
        .select({ scriptureNoteId: NoteScriptureReferences.scriptureNoteId })
        .from(NoteScriptureReferences)
        .innerJoin(Notes, eq(Notes.id, NoteScriptureReferences.noteId))
        .where(
          and(
            inArray(NoteScriptureReferences.scriptureNoteId, ids),
            eq(Notes.userId, userId),
            ne(Notes.noteType, 'scripture'),
            ownNotesWhere(userId),
          ),
        ),
    ]);
    const cited = new Set([...direct.map((row) => row.id), ...viaPill.map((row) => row.scriptureNoteId)]);
    const numbers = new Set<number>();
    for (const row of meta) {
      if (!cited.has(row.noteId)) continue;
      if (row.chapterEnd != null && row.chapterEnd > parts.chapter) continue;
      const end = row.verseEnd ?? row.verse;
      if (end < row.verse || end - row.verse + 1 > VERSE_NODE_CAP) continue;
      for (let verse = row.verse; verse <= end; verse++) numbers.add(verse);
    }
    return [...numbers].sort((a, b) => a - b);
  } catch {
    // A missing table costs the chapter its citations, never its question.
    return [];
  }
}

/**
 * The verses of one chapter the reader engaged with: highlighted in the reader, or cited in a
 * note. The only verses a verse-level question may be about.
 */
export async function loadEngagedVerseNumbersInChapter(
  userId: string,
  parts: { book: string; chapter: number },
): Promise<number[]> {
  const [highlighted, cited] = await Promise.all([
    loadReaderHighlightsInChapter(userId, parts),
    loadCitedVerseNumbersInChapter(userId, parts),
  ]);
  return [...new Set([...highlighted, ...cited])].sort((a, b) => a - b);
}

async function loadChapterMaterialUncached(
  userId: string,
  reference: string | null,
  translation: string,
): Promise<ChapterKnowledgeMaterial> {
  const parts = reference ? chapterKeyPartsFromReference(reference) : null;
  if (!parts) return EMPTY_CHAPTER_MATERIAL;
  const label = chapterReferenceLabel(parts);
  const [html, highlightedNumbers, citedNumbers, knowledge, citedInNotes, lastReadAt, rungPrefs] = await Promise.all([
    fetchVerseText(label, translation).catch(() => ''),
    loadReaderHighlightsInChapter(userId, parts),
    loadCitedVerseNumbersInChapter(userId, parts),
    getKnowledgeForChapter(parts.book, parts.chapter).catch(() => null),
    countNotesCitingChapter(userId, parts),
    loadLastReadAt(userId, parts),
    loadRungPreferences(userId),
  ]);
  const verses = html ? splitChapterHtmlIntoVerses(html) : [];
  const engagedNumbers = [...new Set([...highlightedNumbers, ...citedNumbers])].sort((a, b) => a - b);
  const people = (knowledge?.people ?? []).map((p) => p.name);
  const places = (knowledge?.places ?? []).map((place) => place.name);
  return {
    reference: label,
    book: parts.book,
    chapter: parts.chapter,
    translation,
    verses,
    highlightedNumbers,
    engagedNumbers,
    people,
    places,
    citedInNotes,
    lastReadAt,
    verseCount: verses.length,
    finishCandidates: chapterFinishCandidates(verses, engagedNumbers).length,
    engagedCount: chapterEngagedCueCount(verses, engagedNumbers),
    personCount: askablePeople(people).length,
    placeCount: askablePlaces(places).length,
    highlightCount: highlightedNumbers.length,
    markedAnswerable: chapterMarkedDraw(verses, highlightedNumbers).viable.length,
    ...rungPrefs(reference?.trim() ? passageDislikeSubjectKey(reference) : null),
  };
}

/** Other chapters the reader has turned to, most recent first, for distractors they have met. */
async function listUserReadChapters(
  userId: string,
  exclude: { book: string; chapter: number },
  limit: number,
): Promise<{ book: string; chapter: number }[]> {
  try {
    const rows = await db
      .select({
        book: ReadingEvents.book,
        chapter: ReadingEvents.chapter,
        last: sql<string>`max(${ReadingEvents.createdAt})`,
      })
      .from(ReadingEvents)
      .where(eq(ReadingEvents.userId, userId))
      .groupBy(ReadingEvents.book, ReadingEvents.chapter)
      .orderBy(desc(sql`max(${ReadingEvents.createdAt})`))
      .limit(limit + 1);
    return rows
      .filter((row) => !(row.book === exclude.book && row.chapter === exclude.chapter))
      .slice(0, limit)
      .map((row) => ({ book: row.book, chapter: row.chapter }));
  } catch {
    return [];
  }
}

/** How many other chapters to draw distractors from, and how many a choice needs. */
const CHAPTER_DISTRACTOR_CHAPTERS = 5;
const CHAPTER_DISTRACTORS_NEEDED = 3;

/**
 * "Pick the verse that is in John 3": one opening per chapter the reader has read, then
 * well-known chapters fetched one at a time until three distractors exist. The prefix guard
 * inside `buildChapterVerse` drops any that open like the answer.
 */
async function buildChapterVerseFor(
  userId: string,
  material: ChapterKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): Promise<ChapterVerseExercise | null> {
  if (!material.verses.length) return null;
  const others = await listUserReadChapters(userId, material, CHAPTER_DISTRACTOR_CHAPTERS);
  const cueOf = async (label: string): Promise<string | null> => {
    const html = await fetchVerseText(label, material.translation).catch(() => '');
    return html ? chapterCueFor(splitChapterHtmlIntoVerses(html), `${seed}:${label}`) : null;
  };
  const cues = await Promise.all(others.map((c) => cueOf(chapterReferenceLabel(c))));
  // Chapters of the same book are the look-alikes; the tier decides which side is drawn first.
  const near: string[] = [];
  const far: string[] = [];
  others.forEach((chapter, index) => {
    const cue = cues[index];
    if (cue) (chapter.book === material.book ? near : far).push(cue);
  });
  const fallback: string[] = [];
  const taken = new Set([material.reference, ...others.map(chapterReferenceLabel)]);
  for (const label of WELL_KNOWN_CHAPTERS) {
    if (near.length + far.length + fallback.length >= CHAPTER_DISTRACTORS_NEEDED) break;
    if (taken.has(label)) continue;
    const cue = await cueOf(label);
    if (cue) fallback.push(cue);
  }
  return buildChapterVerse({
    verses: material.verses,
    engagedNumbers: material.engagedNumbers,
    distractorTexts: near,
    farTexts: far,
    fallbackTexts: fallback,
    seed,
    tier,
  });
}

function buildChapterFinishFor(
  material: ChapterKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): ChapterFinishExercise | null {
  const spec = verseClozeSpec(tier);
  return buildChapterFinish({
    verses: material.verses,
    engagedNumbers: material.engagedNumbers,
    seed,
    ratio: spec.ratio,
    maxBlanks: spec.maxBlanks,
  });
}

function buildChapterOrderFor(material: ChapterKnowledgeMaterial, seed: string): ChapterOrderExercise | null {
  return buildChapterOrder({ verses: material.verses, seed });
}

/** "Pick who appears in John 3": people of other read chapters as distractors, the index as fallback. */
async function buildChapterPersonFor(
  userId: string,
  material: ChapterKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): Promise<ChoiceExercise | null> {
  if (!askablePeople(material.people).length) return null;
  const others = await listUserReadChapters(userId, material, 3);
  const pool = (
    await Promise.all(others.map((c) => getKnowledgeForChapter(c.book, c.chapter).catch(() => null)))
  ).flatMap((k) => k?.people.map((p) => p.name) ?? []);
  const fallback = await samplePeopleNames(seed);
  return buildChapterPerson({ people: material.people, pool, fallbackPool: fallback, seed, tier });
}

/**
 * "Pick a place named in this chapter."
 *
 * The same shape as the person rung, drawing its distractors from other chapters the reader has
 * read so a wrong answer is somewhere they have actually been.
 */
async function buildChapterPlaceFor(
  userId: string,
  material: ChapterKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): Promise<ChoiceExercise | null> {
  if (!material.places.length) return null;
  const others = await listUserReadChapters(userId, material, CHAPTER_DISTRACTOR_CHAPTERS);
  const pool = (
    await Promise.all(others.map((c) => getKnowledgeForChapter(c.book, c.chapter).catch(() => null)))
  ).flatMap((k) => k?.places.map((place) => place.name) ?? []);
  const fallback = await samplePlaceNames(seed);
  return buildChapterPlace({ places: material.places, pool, fallbackPool: fallback, seed, tier });
}

/**
 * "Pick the verse you marked in this chapter." Pure, so it takes no round trip: the highlights
 * are already on the material, loaded once per chapter per request.
 */
function buildChapterMarkedFor(
  material: ChapterKnowledgeMaterial,
  seed: string,
  tier: ReviewTier,
): ChapterVerseExercise | null {
  return buildChapterMarked({
    verses: material.verses,
    highlightedNumbers: material.highlightedNumbers,
    seed,
    tier,
  });
}

/** The cue of every verse the reader marked here — all of them are right answers. */
function markedCuesFor(material: ChapterKnowledgeMaterial): string[] {
  const marked = new Set(material.highlightedNumbers);
  return chapterCueCandidates(material.verses)
    .filter((verse) => marked.has(verse.number))
    .map((verse) => verseCue(verse.text, CHAPTER_CUE_WORDS))
    .filter(Boolean);
}

export async function gradeChapterAnswer(
  userId: string,
  item: ReviewItemRow,
  answer: { order?: number[]; option?: string; words?: string[]; promptKey?: string },
): Promise<GradedAnswer | null> {
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  if (item.kind !== 'chapter' || !item.scriptureReference) return null;
  const seed = reviewSeed(item);
  const material = await loadChapterMaterial(userId, item.scriptureReference, translation);
  const rung = chapterRungFor(item.ladderStep, seed, material);
  // The client says which question it was shown. A tab left open across a deploy that changed
  // the ladder would otherwise be marked against a question it never asked.
  if (answer.promptKey && answer.promptKey !== rung.key) return null;
  const tier = askedTier(rung.pass, item);

  if (rung.key === 'chapter.verse' && typeof answer.option === 'string') {
    const exercise = await buildChapterVerseFor(userId, material, seed, tier);
    if (!exercise) return null;
    return {
      correct: gradeChapterVerse(exercise, answer.option),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (rung.key === 'chapter.finish' && Array.isArray(answer.words)) {
    const exercise = buildChapterFinishFor(material, seed, tier);
    if (!exercise) return null;
    const marked = markVerseRebuild(exercise.cloze, answer.words);
    return { correct: marked.correct, correctAnswer: null, parts: marked.parts };
  }
  if (rung.key === 'chapter.order' && Array.isArray(answer.order)) {
    const exercise = buildChapterOrderFor(material, seed);
    if (!exercise) return null;
    const marked = markVerseSequence(exercise, answer.order);
    return { correct: marked.correct, correctAnswer: null, parts: marked.parts };
  }
  if (rung.key === 'chapter.person' && typeof answer.option === 'string') {
    const exercise = await buildChapterPersonFor(userId, material, seed, tier);
    if (!exercise) return null;
    // Anyone the index places in the chapter is right, whichever one the build showed.
    return {
      correct: gradeChoiceExercise(exercise, answer.option, askablePeople(material.people)),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (rung.key === 'chapter.marked' && typeof answer.option === 'string') {
    const exercise = buildChapterMarkedFor(material, seed, tier);
    if (!exercise) return null;
    // Any verse they marked is right, whichever one the build put forward.
    return {
      correct: gradeChapterMarked(exercise, answer.option, markedCuesFor(material)),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (rung.key === 'chapter.place' && typeof answer.option === 'string') {
    const exercise = await buildChapterPlaceFor(userId, material, seed, tier);
    if (!exercise) return null;
    // Anywhere the index names in the chapter is right, whichever one the build showed.
    return {
      correct: gradeChoiceExercise(exercise, answer.option, askablePlaces(material.places)),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  return null;
}

/**
 * What a chapter rung owes once it is answered: the verse that was finished, the three that
 * were ordered (in their true order), the verse whose opening was picked. Nothing on the person
 * rung — the name is the answer, and the route already sends that.
 */
export async function chapterTruthFor(item: ReviewItemRow, userId: string): Promise<string | null> {
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  if (item.kind !== 'chapter' || !item.scriptureReference) return null;
  const seed = reviewSeed(item);
  const material = await loadChapterMaterial(userId, item.scriptureReference, translation);
  const rung = chapterRungFor(item.ladderStep, seed, material);
  const tier = askedTier(rung.pass, item);
  if (rung.key === 'chapter.finish') {
    const exercise = buildChapterFinishFor(material, seed, tier);
    return exercise ? verseHtml(exercise.verse) : null;
  }
  if (rung.key === 'chapter.order') {
    const exercise = buildChapterOrderFor(material, seed);
    return exercise ? versesHtml(exercise.verses) : null;
  }
  if (rung.key === 'chapter.verse') {
    const exercise = await buildChapterVerseFor(userId, material, seed, tier);
    return exercise ? verseHtml(exercise.verse) : null;
  }
  if (rung.key === 'chapter.marked') {
    const exercise = buildChapterMarkedFor(material, seed, tier);
    return exercise ? verseHtml(exercise.verse) : null;
  }
  return null;
}

/**
 * The two rungs that ask for the verse in the reader's own typing, and how much of it counts.
 *
 * The share differs by what the question gave away: the first rung hands over the opening
 * words, the recall rung hands over only the reference.
 */
const FREE_RECALL_KEYS = new Set<ReviewPromptKey>(['verse.recall']);

/** Five asked for, three needed — see `buildVerseNextFor`. */
const VERSE_NEXT_NEIGHBOURS = 5;

/** Verses either side the word bank draws its wrong words from. Two is plenty for three words. */
const CLOZE_BANK_NEIGHBOURS = 2;

/**
 * Rebuild a graded rung's answer key from the item, and mark the reader's answer against it.
 *
 * Recomputed rather than stored: the puzzle is a pure function of `${item.id}:${ladderStep}`
 * and the verse text, so there is nothing to keep and nothing to go stale. It also means the
 * key never travels to the client, which is the point — a `verse.locate` whose answer sits in
 * the page's memory is a multiple choice with the answer written on the back.
 */
export async function gradeVerseAnswer(
  userId: string,
  item: ReviewItemRow,
  answer: { order?: number[]; option?: string; wordIndex?: number; words?: string[]; text?: string; promptKey?: string },
): Promise<GradedAnswer | null> {
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  if (item.kind !== 'verse' || !item.scriptureReference) return null;
  const seedForRung = reviewSeed(item);
  const material = await loadVerseMaterial(userId, item.scriptureReference, translation);
  const rung = verseRungFor(item.ladderStep, seedForRung, material);
  // Same guard as the note grader: disagreement means the question moved under the answer.
  if (answer.promptKey && answer.promptKey !== rung.key) return null;
  const tier = askedTier(rung.pass, item);

  if (VERSE_CONTEXT_KEYS.has(rung.key) && typeof answer.option === 'string') {
    const built = await buildVerseContextFor(userId, item, translation, rung.key, material, seedForRung, tier);
    if (!built) return null;
    return {
      correct: gradeChoiceExercise(built.exercise, answer.option, built.acceptable),
      correctAnswer: built.exercise.options[built.exercise.answerIndex] ?? null,
    };
  }

  if (rung.key === 'verse.recognize' && typeof answer.option === 'string') {
    const exercise = await buildVerseRecognizeFor(userId, item, material.text, translation, tier);
    if (!exercise) return null;
    return {
      correct: gradeVerseNext(exercise, answer.option),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (FREE_RECALL_KEYS.has(rung.key) && typeof answer.text === 'string') {
    /*
     * Graded against what was *asked for*, not against the whole verse.
     *
     * At the lower tiers most of the verse is on screen and the reader writes the rest; marking
     * the coverage share against the full text would score a perfect finish at two thirds.
     */
    const built = buildVerseRecall(material.text, verseRecallMode(tier));
    const marked = markVerseRecall(built.hiddenText, answer.text, RECALL_MIN_SHARE);
    return {
      correct: marked.correct,
      correctAnswer: null,
      parts: marked.parts,
      reached: marked.reached,
      hint: marked.correct ? undefined : recallHint(built.hiddenText, answer.text),
    };
  }
  if (rung.key === 'verse.initials') {
    /*
     * Which shape is graded is decided by the **tier**, never by which field the client sent.
     *
     * Reading the field instead would let a page choose its own marking: send `text` on a
     * tier-0 item and the all-or-nothing subsequence match runs against a verse that was mostly
     * on screen. The tier is derived from stored state the client cannot set.
     */
    const share = verseInitialsShare(tier);
    const exercise = buildVerseInitials(material.text, seedForRung, share);
    if (!exercise) return null;
    if (exercise.tier < 2 && Array.isArray(answer.words)) {
      const marked = markVerseInitialsParts(exercise, answer.words);
      return {
        correct: marked.correct,
        correctAnswer: null,
        parts: marked.parts,
        hint: marked.correct ? undefined : blankHint(exercise.reduced, answer.words, marked.parts),
      };
    }
    if (exercise.tier === 2 && typeof answer.text === 'string') {
      const marked = markVerseInitials(material.text, answer.text);
      return {
        correct: marked.correct,
        correctAnswer: null,
        parts: marked.parts,
        reached: marked.reached,
        hint: marked.correct ? undefined : wordHint(material.text, answer.text),
      };
    }
    return null;
  }
  if (rung.key === 'verse.keywords' && Array.isArray(answer.words)) {
    const count = verseKeywordsCount(tier);
    const marked = markVerseKeywords(material.text, answer.words, count);
    return {
      correct: marked.correct,
      correctAnswer: null,
      parts: marked.parts,
      hint: marked.correct ? undefined : keywordHint(material.text, answer.words, seedForRung),
    };
  }
  if (rung.key === 'verse.before' && typeof answer.option === 'string') {
    const exercise = await buildVerseBeforeFor(item, material.text, seedForRung, translation, material.engagedNumbers);
    if (!exercise) return null;
    return {
      correct: gradeVerseBefore(exercise, answer.option),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (rung.key === 'verse.marked' && typeof answer.option === 'string') {
    const exercise = await buildVerseMarkedFor(item, material, seedForRung, translation, tier);
    if (!exercise) return null;
    return {
      correct: gradeVerseMarked(exercise, answer.option, material.markedSpan ?? ''),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }
  if (rung.key === 'verse.book' && typeof answer.option === 'string') {
    const exercise = await buildVerseBookFor(userId, item, seedForRung, tier);
    if (!exercise) return null;
    return {
      correct: gradeChoiceExercise(exercise, answer.option, [exercise.options[exercise.answerIndex]]),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }

  const isSequence = rung.key === 'verse.sequence' && Array.isArray(answer.order);
  const isLocate = rung.key === 'verse.locate' && typeof answer.option === 'string';
  const isNext = rung.key === 'verse.next' && typeof answer.option === 'string';
  const isAltered = rung.key === 'verse.altered' && Number.isInteger(answer.wordIndex);
  const isRebuild = rung.key === 'verse.rebuild' && Array.isArray(answer.words);
  if (!isSequence && !isLocate && !isNext && !isAltered && !isRebuild) return null;

  if (isRebuild) {
    const html = await fetchVerseText(item.scriptureReference, translation);
    if (!html) return null;
    const spec = verseClozeSpec(tier);
    const cloze = buildVerseCloze(stripHtml(html), reviewSeed(item), spec.ratio, {
      maxBlanks: spec.maxBlanks,
    });
    const marked = markVerseRebuild(cloze, answer.words!);
    return {
      correct: marked.correct,
      correctAnswer: null,
      parts: marked.parts,
      hint: marked.correct ? undefined : blankHint(cloze.blanks, answer.words!, marked.parts),
    };
  }

  if (isAltered) {
    const exercise = await buildVerseAlteredFor(item, translation);
    if (!exercise) return null;
    return { correct: gradeVerseAltered(exercise, answer.wordIndex!), correctAnswer: null };
  }

  if (isNext) {
    const exercise = await buildVerseNextFor(item, translation, tier);
    if (!exercise) return null;
    return {
      correct: gradeVerseNext(exercise, answer.option!),
      correctAnswer: exercise.options[exercise.answerIndex] ?? null,
    };
  }

  const html = await fetchVerseText(item.scriptureReference, translation);
  if (!html) return null;
  const text = stripHtml(html);
  const seed = reviewSeed(item);

  if (isSequence) {
    const exercise = buildVerseSequence(text, seed, verseSequenceMaxPhrases(tier));
    if (!exercise) return null;
    const marked = markVerseSequence(exercise, answer.order!);
    return { correct: marked.correct, correctAnswer: null, parts: marked.parts };
  }

  const exercise = await buildVerseLocateFor(userId, item, text, seed, tier);
  if (!exercise) return null;
  return {
    correct: gradeVerseLocate(exercise, answer.option!),
    correctAnswer: exercise.options[exercise.answerIndex] ?? null,
  };
}

/**
 * Can this note be asked anything at all?
 *
 * The floor under the note ladder. Every rung needs material the reader committed — a body to
 * quote, a passage cited, a link drawn — and a note with none of those has no question that is
 * not invented. There is deliberately no reflective fallback: those five prompts left for Home,
 * and putting one back here as a safety net would undo the change.
 */
export async function noteHasReviewableMaterial(userId: string, noteId: string): Promise<boolean> {
  const material = (await loadNoteMaterial(userId, [noteId])).get(noteId);
  return Boolean(material && resolveNoteRung(0, material));
}

/**
 * How a note is named *as an option*, which is not how it is named as a row.
 *
 * `noteLabel` falls back to the note's own opening line, and that is right for a row — it shows
 * you which note without you opening it. It is wrong here, because the question quotes the
 * note's body, so the opening line can be the fragment itself. An option that repeats the
 * question is the answer.
 *
 * Title, then the first passage it cites, then when it was written. Never the excerpt.
 */
function noteOptionLabel(row: {
  id: string;
  title: string | null;
  createdAt: Date | null;
  passage?: string | null;
}): { label: string; distinguishing: boolean } {
  const title = displayTitle(row.title);
  // A note titled "August 13, 2026" is a date wearing a title. It names *when*, not *what*, so
  // it cannot be told from the next day's note by anyone reading a sentence out of one.
  if (title && labelNamesWhat(title)) return { label: title, distinguishing: true };
  if (row.passage?.trim()) return { label: row.passage.trim(), distinguishing: true };
  if (title) return { label: title, distinguishing: false };
  const written = row.createdAt;
  if (written) {
    return {
      label: `Written ${written.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
      distinguishing: false,
    };
  }
  return { label: 'A note', distinguishing: false };
}


/** The option label for specific notes, which may be older than the pool reaches. */
async function loadNoteSubjectLabels(
  userId: string,
  noteIds: readonly string[],
): Promise<Map<string, { label: string; distinguishing: boolean }>> {
  const unique = [...new Set(noteIds.filter(Boolean))];
  const out = new Map<string, { label: string; distinguishing: boolean }>();
  if (!unique.length) return out;

  const [rows, resolved] = await Promise.all([
    db
      .select({ id: Notes.id, title: Notes.title, createdAt: Notes.createdAt })
      .from(Notes)
      .where(and(eq(Notes.userId, userId), inArray(Notes.id, unique))),
    loadTitles(userId, unique),
  ]);

  for (const row of rows) {
    out.set(
      row.id,
      noteOptionLabel({
        id: row.id,
        title: row.title,
        createdAt: row.createdAt,
        passage: resolved.get(row.id)?.passage ?? null,
      }),
    );
  }
  return out;
}

/**
 * How wide the option pool is drawn.
 *
 * Generously, on purpose: every acceptable answer is barred from being a distractor, so a note
 * citing three passages the reader has also studied elsewhere shrinks the usable pool by three.
 */
const NOTE_OPTION_POOL_LIMIT = 60;

/**
 * Everything a note rung needs, built once so the reveal and the grader cannot disagree.
 *
 * Both call this. The reveal keeps `options` and throws the key away; the grader keeps the key
 * and throws the options away. One function means there is no second implementation to drift —
 * and the inputs are `loadNoteChoiceSets`, the same ones the probe decided the rung from, so a
 * rung the list promised is a rung this can build.
 */
async function buildNoteExercise(
  userId: string,
  item: ReviewItemRow,
): Promise<{ rung: ReviewPromptKey; exercise: ChoiceExercise; acceptable: string[] } | null> {
  if (item.kind !== 'note' || !item.noteId) return null;

  const [material, sets] = await Promise.all([
    loadNoteMaterial(userId, [item.noteId]),
    loadNoteChoiceSets(userId, [item.noteId]),
  ]);
  const noteMaterial = material.get(item.noteId);
  const set = sets.get(item.noteId);
  if (!noteMaterial || !set) return null;
  const seed = reviewSeed(item);
  const rung = resolveNoteRung(item.ladderStep, noteMaterial, seed);
  if (!rung) return null;

  // The Takeaway card is self-rated: nothing to build, nothing to mark. The reader's own verdict
  // is the outcome (`verdict ?? outcome` in the route).
  if (rung === 'note.takeaway') return null;
  const input = rung === 'note.passage' ? set.passage : set.connect;
  // Notes have no maintenance loop, so the tier is the streak's alone.
  const exercise = buildNoteChoice({ ...input, seed, tier: askedTier(0, item) });
  return exercise ? { rung, exercise, acceptable: [...input.acceptable] } : null;
}

/**
 * Whether an answer was right, and what the right answer was.
 *
 * The second half is only filled in for the rungs where the answer is one of the options on
 * screen. On the rungs built out of the verse itself — put it back in order, fill the gaps, find
 * the changed word — the correct answer *is* the verse, and `verseTruthFor` already hands that
 * back once the question is done with.
 */
export interface GradedAnswer {
  correct: boolean;
  correctAnswer: string | null;
  /**
   * Which parts of the answer were right, aligned to what the reader submitted — the gaps they
   * filled, the words they named, the phrases they placed, the words they wrote. Absent on the
   * rungs that have no parts: one tap has nothing to break down.
   */
  parts?: boolean[];
  /** How much of the verse a written answer reached. Names nothing; it is a count. */
  reached?: { matched: number; total: number };
  /**
   * One thing to go on for the next try. Only ever computed for a wrong answer, and the route
   * only ever sends it while there is a go left — see `ReviewHint`.
   */
  hint?: ReviewHint;
}

/**
 * What the reader is given after a miss, when the question is still in front of them.
 *
 * A retry that repeats the identical question with no new information is a second chance to make
 * the same mistake; a retry that hands over one piece is the repetition this feature is for.
 *
 * **Computed, never stored.** The grader rebuilds the exercise from the same seed and tier it was
 * asked at, looks at what missed, and names one thing. A second identical attempt yields the same
 * hint, which is correct — nothing about the reader's progress has changed.
 *
 * A hinted answer can never earn the long interval: the outcome route already maps every
 * second-or-later attempt to `almost`, so the most a hint can buy is a few days rather than a
 * fortnight. That is the price, and it is the right one — help is not the same as recall.
 */
export type ReviewHint =
  /** A gap, filled. The reader sees the word appear in place and locked. */
  | { kind: 'blank'; index: number; word: string }
  /** The next few words of what they were asked to produce, from where they got to. */
  | { kind: 'lead'; text: string }
  /** One word they have not reached yet, named. */
  | { kind: 'word'; word: string }
  /** The first letter of a word that would have counted. */
  | { kind: 'letter'; letter: string };

/** How many words a `lead` hint hands over. Enough to restart a sentence, not to finish it. */
const HINT_LEAD_WORDS = 3;

/**
 * The first gap that is wrong or empty, filled in.
 *
 * Deterministic and dull on purpose: the first one they have not got. Walking to a *random*
 * missing gap would mean a second identical attempt hinting at a different word, which reads as
 * the exercise changing under them.
 */
function blankHint(
  blanks: readonly { word: string }[],
  answers: readonly string[],
  parts: readonly boolean[],
): ReviewHint | undefined {
  for (let i = 0; i < blanks.length; i++) {
    if (parts[i] === true) continue;
    if (!blanks[i]?.word) continue;
    return { kind: 'blank', index: i, word: blanks[i].word };
  }
  return undefined;
}

/** Where the reader got to in what they were asked to produce, plus the next few words. */
function recallHint(hiddenText: string, attempt: string): ReviewHint | undefined {
  const wanted = hiddenText.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!wanted.length) return undefined;
  const marked = markVerseRecall(hiddenText, attempt, RECALL_MIN_SHARE);
  /*
   * `reached.matched` counts content words; the lead has to start at a *token*. Walking forward
   * to the token after the last content word they landed gives a hint that continues their
   * sentence rather than one that restates it.
   */
  const from = Math.min(wanted.length - 1, Math.max(0, marked.reached.matched));
  const text = wanted.slice(from, from + HINT_LEAD_WORDS).join(' ');
  return text ? { kind: 'lead', text } : undefined;
}

/** The first content word of the verse the reader has not reached. */
function wordHint(text: string, attempt: string): ReviewHint | undefined {
  const marked = markVerseInitials(text, attempt);
  const words = contentWords(text);
  const next = words[Math.min(words.length - 1, Math.max(0, marked.reached.matched))];
  return next ? { kind: 'word', word: next } : undefined;
}

/** A letter that would have counted, for the rung where any of several words is right. */
function keywordHint(
  text: string,
  words: readonly string[],
  seed: string,
): ReviewHint | undefined {
  const used = new Set(words.map((word) => word.trim().toLowerCase()).filter(Boolean));
  const options = contentWords(text).filter((word) => !used.has(word.toLowerCase()));
  if (!options.length) return undefined;
  const letter = options[seededIndex(`${seed}:hint`, options.length)].charAt(0);
  return letter ? { kind: 'letter', letter } : undefined;
}

/**
 * Mark a note rung, rebuilt from the same inputs the question was built from.
 *
 * Returns null when the effective rung has moved since the question was shown — the reader
 * deleted the link they were about to be asked about, say. `graded ?? outcome` in the route
 * then falls back to their own verdict, which is the safe failure.
 */
export async function gradeNoteAnswer(
  userId: string,
  item: ReviewItemRow,
  answer: { option?: string; promptKey?: string },
): Promise<GradedAnswer | null> {
  if (typeof answer.option !== 'string') return null;
  const built = await buildNoteExercise(userId, item);
  if (!built) return null;
  // The client tells us which question it was shown; disagreement means the material moved.
  if (answer.promptKey && answer.promptKey !== built.rung) return null;
  return {
    correct: gradeNoteChoice(built.exercise, answer.option, built.acceptable),
    correctAnswer: built.exercise.options[built.exercise.answerIndex] ?? null,
  };
}

/**
 * Which rung this item is being asked on, and nothing else.
 *
 * The outcome route needs one string — the resolved prompt key, which decides how many goes the
 * reader gets — and was getting it by building the item's whole view: framing lines, node states,
 * thread titles, the note label pool, every row's provenance sentence. Measured against a real
 * account that was 1.1 of the 2.9 seconds it took to record a single answer.
 *
 * Resolved exactly the way `buildReviewItemViews` resolves it, through the same three functions
 * and the same seed, because a route that graded against a different rung than the one the reader
 * was shown would be worse than a slow one.
 */
export async function askedRungFor(
  userId: string,
  item: ReviewItemRow,
): Promise<ReviewPromptKey | null> {
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  const kind = item.kind as ReviewItemKind;
  if (!isReviewAskableKind(kind)) return null;

  if (kind === 'church') {
    const definition = await loadChurchQuestion(item);
    return definition ? pickPromptKey('church', item.reviewCount, 0, item.id, undefined, undefined, definition.kind) : null;
  }

  if (kind === 'note') {
    if (!item.noteId) return null;
    const material = (await loadNoteMaterial(userId, [item.noteId])).get(item.noteId);
    return material ? resolveNoteRung(item.ladderStep, material, reviewSeed(item)) : null;
  }

  if (kind === 'chapter') {
    const material = await loadChapterMaterial(userId, item.scriptureReference, translation);
    return chapterRungFor(item.ladderStep, reviewSeed(item), material).key;
  }
  const material = await loadVerseMaterial(userId, item.scriptureReference, translation);
  return verseRungFor(item.ladderStep, reviewSeed(item), material).key;
}

/**
 * One door for marking, whatever the kind.
 *
 * The route used to choose between two graders with a ternary, which made a third kind fall
 * into whichever branch was the `else` — a chapter would have been marked as a verse and
 * returned null, and null on a graded rung means the client's own verdict is recorded as truth.
 */
export async function gradeAnswerFor(
  userId: string,
  item: ReviewItemRow,
  answer: { order?: number[]; option?: string; wordIndex?: number; words?: string[]; text?: string; promptKey?: string; pairs?: number[] },
): Promise<GradedAnswer | null> {
  switch (item.kind) {
    case 'note':
      return gradeNoteAnswer(userId, item, answer);
    case 'verse':
      return gradeVerseAnswer(userId, item, answer);
    case 'chapter':
      return gradeChapterAnswer(userId, item, answer);
    case 'church':
      return gradeChurchAnswer(item, answer);
    default:
      return null;
  }
}

/** The definition behind a `church` item, if it can still be asked. */
async function loadChurchQuestion(item: ReviewItemRow): Promise<ChurchExerciseDefinition | null> {
  if (item.kind !== 'church' || !item.churchExerciseId) return null;
  const definition = (await loadChurchExerciseDefinitions([item.churchExerciseId])).get(item.churchExerciseId);
  return churchQuestionIsAskable(definition) ? definition! : null;
}

/**
 * The church question as this reader is shown it, rebuilt from the item's seed — so the list,
 * the reveal and the grader agree on which option is where without anything being stored.
 */
function buildChurchQuestion(definition: ChurchExerciseDefinition, item: ReviewItemRow) {
  const seed = reviewSeed(item);
  const content = definition.content;
  if (!content) return null;
  if (definition.kind === 'choice' && 'correctIndex' in content) {
    return { kind: 'choice' as const, exercise: buildChurchChoice(content, seed), content };
  }
  if (definition.kind === 'order' && 'items' in content) {
    return { kind: 'order' as const, exercise: buildChurchOrder(content, seed), content };
  }
  if (definition.kind === 'match' && 'pairs' in content) {
    return { kind: 'match' as const, exercise: buildChurchMatch(content, seed), content };
  }
  return null;
}

/**
 * Marked against the church's own key. The right answer is named only for a wrong final
 * answer, the way every other rung does it; for ordering and matching it is spelled out.
 */
export async function gradeChurchAnswer(
  item: ReviewItemRow,
  answer: { order?: number[]; option?: string; pairs?: number[] },
): Promise<GradedAnswer | null> {
  const definition = await loadChurchQuestion(item);
  if (!definition) return null;
  const built = buildChurchQuestion(definition, item);
  if (!built) return null;
  if (built.kind === 'choice' && typeof answer.option === 'string') {
    return {
      correct: gradeChurchChoice(built.exercise, answer.option),
      correctAnswer: built.exercise.options[built.exercise.answerIndex] ?? null,
    };
  }
  if (built.kind === 'order' && Array.isArray(answer.order)) {
    const marked = markChurchOrder(built.exercise, answer.order);
    return { correct: marked.correct, correctAnswer: churchExerciseTruth(built.content), parts: marked.parts };
  }
  if (built.kind === 'match') {
    const pairs = parseChurchMatchAnswer(answer.pairs, built.exercise.right.length);
    if (!pairs) return null;
    const marked = markChurchMatch(built.exercise, pairs);
    return { correct: marked.correct, correctAnswer: churchExerciseTruth(built.content), parts: marked.parts };
  }
  return null;
}

/** What the reader sees after they answer, or after they give up and open it. */
export async function buildReviewReveal(
  userId: string,
  item: ReviewItemRow,
): Promise<ReviewRevealPayload> {
  // Needs nothing the exercise does, so it loads beside it rather than after it.
  const annotationPending = loadItemAnnotation(userId, item);
  const translation = askedTranslation(item, await loadDefaultTranslation(userId));
  const payload: ReviewRevealPayload = {};

  if (item.kind === 'verse') {
    if (item.scriptureReference) {
      const html = await fetchVerseText(item.scriptureReference, translation);
      payload.verseText = html || null;
      if (item.kind === 'verse' && html) {
        const text = stripHtml(html);
        const seed = reviewSeed(item);
        /*
         * Which rung this is, rather than which number the step happens to be. Past the top of
         * the ladder the same rungs come round again on a maintenance pass, and every branch
         * below has to recognise them when they do.
         */
        const material = await loadVerseMaterial(userId, item.scriptureReference, translation);
        const rung = verseRungFor(item.ladderStep, seed, material);
        const tier = askedTier(rung.pass, item);
        if (VERSE_CONTEXT_KEYS.has(rung.key)) {
          const built = await buildVerseContextFor(userId, item, translation, rung.key, material, seed, tier);
          // Options only. The verse stays on screen: it is the question, not the answer.
          payload.choice = built ? { options: built.exercise.options, opening: false } : null;
        }
        if (rung.key === 'verse.recognize') {
          const exercise = await buildVerseRecognizeFor(userId, item, text, translation, tier);
          // Openings, and the verse withheld: it is the answer on this rung now.
          payload.choice = exercise ? { options: exercise.options, opening: true } : null;
          payload.verseText = null;
        }
        if (FREE_RECALL_KEYS.has(rung.key)) {
          /*
           * At the top tier the prompt is the whole question and nothing is built. Below it the
           * reader is given a way in — most of the verse to finish, or its opening few words —
           * and `shown` is that much and no more. The rest is still withheld and still comes
           * back as truth once the answer is in.
           */
          const built = buildVerseRecall(text, verseRecallMode(tier));
          /*
           * `words` is how many words are left to write, for the ticks the card fills as the
           * reader writes — a sense of how far there is to go, never which words. Withheld at the
           * top tier, like the gap widths: the last helpers go when the verse is meant to be
           * produced from memory.
           */
          payload.recall = {
            shown: built.shown,
            mode: built.mode,
            ...(built.mode !== 'reference' && built.hiddenWords > 0 ? { words: built.hiddenWords } : {}),
          };
          /*
           * A child says the verse aloud rather than typing it, then looks and says how it went
           * (Look back's one self-rated card), so theirs keeps the verse to show after trying.
           * Nothing is graded against it.
           */
          if (!isChildReader(userId)) payload.verseText = null;
        }
        if (rung.key === 'verse.initials') {
          const exercise = buildVerseInitials(text, seed, verseInitialsShare(tier));
          // `reduced` is the answer key and never leaves the server; the letters are the question.
          payload.initials = exercise
            ? {
                initials: exercise.initials,
                wordCount: exercise.wordCount,
                tier: exercise.tier,
                segments: exercise.segments ?? null,
              }
            : null;
          if (payload.initials) payload.verseText = null;
        }
        if (rung.key === 'verse.keywords') {
          payload.keywords = buildVerseKeywords(text, verseKeywordsCount(tier));
          // As recall above: a child names the words aloud, then checks them against the verse.
          if (payload.keywords && !isChildReader(userId)) payload.verseText = null;
        }
        if (rung.key === 'verse.before') {
          const exercise = await buildVerseBeforeFor(item, text, seed, translation, material.engagedNumbers);
          payload.before = exercise ? { options: exercise.options } : null;
          // One of the two openings is this verse; showing it would mark the pair.
          if (exercise) payload.verseText = null;
        }
        if (rung.key === 'verse.book') {
          const exercise = await buildVerseBookFor(userId, item, seed, tier);
          if (exercise) {
            const marked = readerSpanFragment(
              await loadReaderSpan(userId, item.scriptureReference),
              text,
            );
            const stem = verseLocateStem(text, marked);
            payload.locate = stem
              ? {
                  phrase: stem.phrase,
                  options: exercise.options,
                  leading: stem.leading,
                  trailing: stem.trailing,
                }
              : null;
          } else {
            payload.locate = null;
          }
          payload.verseText = null;
        }
        if (rung.key === 'verse.rebuild') {
          // A later pass hides more, and the seed carries the step, so it hides a different set.
          const spec = verseClozeSpec(tier);
          const cloze = buildVerseCloze(text, seed, spec.ratio, { maxBlanks: spec.maxBlanks });
          // The pieces either side of each gap, so the page can put an input where the gap is
          // rather than a picture of one. `display` is never sent: it is unfillable.
          // `uniformWidths` withdraws the letter-count hint at the top tier.
          /*
           * The bank's wrong words come from the verses either side where they can: a word from
           * the verse on screen sits beside the gap it is meant to be wrong for ("bears ___
           * fruit" offered "fruit"). The same fetches `verse.next` makes, so they are usually
           * cached; a failed one just leaves the verse's own words to fall back on.
           */
          let bank: string[] | undefined;
          // A child places words at every tier; the gaps still grow with the tier.
          if ((spec.wordBank || isChildReader(userId)) && cloze.blanks.length > 0 && item.scriptureReference) {
            const nearby = await Promise.all(
              neighbourVerseAddresses(item.scriptureReference, CLOZE_BANK_NEIGHBOURS).map((address) =>
                fetchVerseText(formatVerseAddress(address), translation).catch(() => null),
              ),
            );
            bank = buildClozeBank(
              cloze,
              seed,
              nearby.filter((html): html is string => Boolean(html)).map((html) => stripHtml(html)),
            );
          }
          payload.cloze =
            cloze.blanks.length > 0
              ? { ...clozeSegments(cloze, { uniformWidths: spec.uniformWidths }), ...(bank ? { bank } : {}) }
              : null;
          /*
           * The gaps, not the verse. This rung shipped both and rendered neither: it was not
           * graded, so the reveal was only fetched after "Check the verse", and the dock had no
           * branch for a cloze — the reader got a textarea and then the whole passage. Fetching
           * it up front is what makes the exercise appear, and the answer has to stop coming
           * with it.
           */
          if (cloze.blanks.length > 0) payload.verseText = null;
        }
        if (rung.key === 'verse.sequence') {
          const exercise = buildVerseSequence(text, seed, verseSequenceMaxPhrases(tier));
          // Phrases only. `order` is the answer, and stays here — as does the verse itself,
          // which is the same information in one line.
          payload.sequence = exercise ? { phrases: exercise.phrases } : null;
          if (exercise) payload.verseText = null;
        }
        if (rung.key === 'verse.next') {
          const exercise = await buildVerseNextFor(item, translation, tier);
          // The verse asked about stays: it is the question, not the answer.
          payload.next = exercise ? { options: exercise.options } : null;
        }
        if (rung.key === 'verse.altered') {
          const exercise = await buildVerseAlteredFor(item, translation);
          payload.altered = exercise ? { tokens: exercise.tokens } : null;
          // The true verse alongside a falsified one would answer the question, and worse,
          // would print the passage twice with only one of them right.
          if (exercise) payload.verseText = null;
        }
        if (rung.key === 'verse.marked') {
          const exercise = await buildVerseMarkedFor(item, material, seed, translation, tier);
          payload.choice = exercise ? { options: exercise.options, opening: false } : null;
          /*
           * The verse stays when every option is a run of it: the highlighting is the question,
           * not the words, and the card lets the reader choose *on* the verse, painting each
           * option where it sits. It shipped withholding the verse, so that card never once
           * rendered. Where an option had to come from a neighbouring verse, the verse would rule
           * it out at a glance, so it is withheld then and the options stand alone.
           */
          if (exercise && !verseMarkedFitsVerse(text, exercise.options)) payload.verseText = null;
        }
        if (rung.key === 'verse.locate') {
          // The reader's own marked span, where one fits; the verse's middle otherwise.
          const exercise = await buildVerseLocateFor(
            userId,
            item,
            text,
            seed,
            tier,
            readerSpanFragment(await loadReaderSpan(userId, item.scriptureReference), text),
          );
          payload.locate = exercise
            ? {
                phrase: exercise.phrase,
                options: exercise.options,
                leading: exercise.leading,
                trailing: exercise.trailing,
              }
            : null;
          // The verse text itself would give the answer away on this rung.
          payload.verseText = null;
        }
      }
    }
  }

  /*
   * A chapter rung ships its exercise and never the chapter's text: on every rung here the text
   * is the key. The same payload fields the verse rungs use, so the dock renders these through
   * the branches it already has.
   */
  if (item.kind === 'chapter' && item.scriptureReference) {
    const seed = reviewSeed(item);
    const material = await loadChapterMaterial(userId, item.scriptureReference, translation);
    const rung = chapterRungFor(item.ladderStep, seed, material);
    const tier = askedTier(rung.pass, item);
    if (rung.key === 'chapter.verse') {
      const exercise = await buildChapterVerseFor(userId, material, seed, tier);
      payload.choice = exercise ? { options: exercise.options, opening: true } : null;
    }
    if (rung.key === 'chapter.finish') {
      const spec = verseClozeSpec(tier);
      const exercise = buildChapterFinishFor(material, seed, tier);
      /* The chapter's other verses give the bank its wrong words: on the page they are not, so
         a tile is a real choice rather than a word the reader can see beside the gap. */
      const bank =
        exercise && spec.wordBank
          ? buildClozeBank(
              exercise.cloze,
              seed,
              material.verses.filter((verse) => verse.number !== exercise.verse.number).map((verse) => verse.text),
            )
          : undefined;
      payload.cloze = exercise
        ? { ...clozeSegments(exercise.cloze, { uniformWidths: spec.uniformWidths }), ...(bank ? { bank } : {}) }
        : null;
    }
    if (rung.key === 'chapter.order') {
      const exercise = buildChapterOrderFor(material, seed);
      payload.sequence = exercise ? { phrases: exercise.phrases } : null;
    }
    if (rung.key === 'chapter.person') {
      const exercise = await buildChapterPersonFor(userId, material, seed, tier);
      payload.choice = exercise ? { options: exercise.options, opening: false } : null;
    }
    if (rung.key === 'chapter.place') {
      const exercise = await buildChapterPlaceFor(userId, material, seed, tier);
      payload.choice = exercise ? { options: exercise.options, opening: false } : null;
    }
    if (rung.key === 'chapter.marked') {
      const exercise = buildChapterMarkedFor(material, seed, tier);
      // Openings, so the reader recognises the words rather than a verse number.
      payload.choice = exercise ? { options: exercise.options, opening: true } : null;
    }
  }

  /*
   * A note rung ships its options and its fragment, and nothing else. `answerIndex` stays here,
   * exactly as it does for the verse rungs — a multiple choice whose key is in the page is a
   * multiple choice with the answer written on the back.
   */
  if (item.kind === 'note') {
    const built = await buildNoteExercise(userId, item);
    // The options, and never `answerIndex`.
    payload.noteChoice = built ? { options: built.exercise.options } : null;
  }

  /*
   * A church's question, on the cards the dock already has: options on the choice card, pieces
   * on the ordering card, two columns on the matching card. Never `answerIndex`, `order` or
   * `key` — the church's answer stays on the server like every other.
   */
  if (item.kind === 'church') {
    const definition = await loadChurchQuestion(item);
    const built = definition ? buildChurchQuestion(definition, item) : null;
    if (built?.kind === 'choice') payload.choice = { options: built.exercise.options, opening: false };
    if (built?.kind === 'order') payload.sequence = { phrases: built.exercise.phrases };
    if (built?.kind === 'match') payload.match = { left: built.exercise.left, right: built.exercise.right };
  }

  /*
   * No note body. The reveal used to carry the note's whole HTML (and a Thread's member list),
   * and nothing on the page read either: a note is opened in the real editor, never rendered
   * from here. It was the heaviest field on the payload and a query on every exercise.
   */

  /*
   * Where this came from, for the card that is shown once the answering is over.
   *
   * The result card said what was asked, what the reader answered and when it comes back, and
   * nothing at all about the thing in their Harvous the question was made from. A verse item
   * exists *because* they marked it while reading, or wrote something on it — and that is the
   * connection the whole feature is for. The reveal already carried the note's title and body
   * and the dock threw them away; this adds the one thing it never fetched.
   *
   * Only the source label and the annotation. The framing line belongs to the item view, which
   * the client holds.
   */
  payload.context = {
    sourceLabel: item.sourceLabel ?? null,
    sourceAt: item.sourceAt ? item.sourceAt.toISOString() : null,
    annotation: await annotationPending,
  };

  return payload;
}

/**
 * The reader's highlights that take in one verse, newest first, with any thought written on them.
 *
 * Prefix-matched on the chapter (the index-friendly half) and filtered by containment (the half
 * that understands ranges), so a highlight on "John 15:5-7" is found for John 15:6. Archived
 * highlights are left out: they are not part of the reader's study any more.
 */
export async function loadCoveringMarks(
  userId: string,
  at: { book: string; chapter: number; verse: number },
  options: { excludeId?: string } = {},
): Promise<{ id: string; reference: string; excerpt: string | null; thought: string | null }[]> {
  const rows = await db
    .select({
      id: StudyThreadEntries.id,
      reference: StudyThreadEntries.scriptureReference,
      excerpt: StudyThreadEntries.scripturePassageExcerpt,
      miniNoteBody: StudyThreadEntries.miniNoteBody,
      notesBody: StudyThreadEntries.notesBody,
      createdAt: StudyThreadEntries.createdAt,
      updatedAt: StudyThreadEntries.updatedAt,
    })
    .from(StudyThreadEntries)
    .where(
      and(
        eq(StudyThreadEntries.userId, userId),
        isNull(StudyThreadEntries.parentNoteId),
        eq(StudyThreadEntries.isArchived, false),
        or(
          eq(StudyThreadEntries.scriptureReference, `${at.book} ${at.chapter}:${at.verse}`),
          like(StudyThreadEntries.scriptureReference, `${at.book} ${at.chapter}:%`),
        ),
      ),
    );
  return rows
    .filter((row) => row.id !== options.excludeId && referenceCoversVerse(row.reference, at))
    .sort(
      (a, b) =>
        (b.updatedAt ?? b.createdAt).getTime() - (a.updatedAt ?? a.createdAt).getTime(),
    )
    .map((row) => ({
      id: row.id,
      reference: row.reference ?? '',
      excerpt: row.excerpt,
      thought: stripHtml(row.miniNoteBody || row.notesBody || '').trim() || null,
    }));
}

/**
 * The highlight or note the item was made from, in the reader's own words.
 *
 * `ReviewItems.studyThreadEntryId` has been on the row since highlights became reviewable and
 * nothing ever read it back: the reveal touched `StudyThreadEntries` nowhere, so a question
 * built from a passage someone marked and wrote a paragraph about revealed the parent note's
 * body and not one word of the marking itself.
 *
 * Both halves are optional and either may be missing: a highlight with no note attached is a
 * quote and nothing else, and a thought written on a passage with the span since detached is a
 * thought with no quote. The card renders whichever it is given.
 */
async function loadItemAnnotation(
  userId: string,
  item: ReviewItemRow,
): Promise<ReviewItemAnnotation | null> {
  /*
   * No stamped highlight — an item made before the engine recorded one, or one whose highlight
   * was since deleted with others still covering the verse. The newest mark covering the verse
   * stands in, one carrying a written thought first, so existing items show the reader's words
   * with no backfill.
   */
  let entryId = item.studyThreadEntryId;
  if (!entryId) {
    if (item.kind !== 'verse' || !item.scriptureReference) return null;
    try {
      const at = lastVerseOf(item.scriptureReference);
      if (!at) return null;
      const covering = await loadCoveringMarks(userId, at);
      const best = covering.find((mark) => mark.thought) ?? covering[0];
      if (!best) return null;
      entryId = best.id;
    } catch {
      return null;
    }
  }
  try {
    const [row] = await db
      .select({
        excerpt: StudyThreadEntries.scripturePassageExcerpt,
        miniNoteBody: StudyThreadEntries.miniNoteBody,
        notesBody: StudyThreadEntries.notesBody,
      })
      .from(StudyThreadEntries)
      .where(
        and(
          eq(StudyThreadEntries.id, entryId),
          // Scoped to the reader, because an id alone is not an authorisation.
          eq(StudyThreadEntries.userId, userId),
        ),
      );
    if (!row) return null;
    const quote = stripHtml(row.excerpt ?? '').trim() || null;
    const thought = stripHtml(row.miniNoteBody || row.notesBody || '').trim() || null;
    if (!quote && !thought) return null;
    /*
     * Which field holds the thought, and its HTML as written, so the result card can add a line
     * to it through the ordinary highlight edit. The short thought is the default home for one.
     */
    const field = row.miniNoteBody?.trim() || !row.notesBody?.trim() ? 'miniNoteBody' : 'notesBody';
    return {
      quote,
      thought,
      entryId,
      field,
      thoughtHtml: (field === 'miniNoteBody' ? row.miniNoteBody : row.notesBody) ?? '',
    };
  } catch {
    // A missing table or column costs the card one block, never the answer the reader is owed.
    return null;
  }
}

/**
 * A highlight was deleted: retire what was anchored to it.
 *
 * Archived rather than deleted, matching how a challenge is retired rather than removed. The
 * reader's answers to this item are in ReviewEvents and are worth keeping — the item is what
 * has no subject any more, not the history of having worked at it.
 *
 * **Only what the reader added from the highlight is retired outright.** An engine item is about
 * the *verse*, and the highlight was only its provenance: deleting one of two marks on John 15:6,
 * or a highlight on a verse three notes cite, leaves a verse the reader still engaged with. Those
 * lose the link (the reveal then falls back to whatever still covers the verse) and are archived
 * only when nothing of the reader's — no other highlight covering the verse, no citing note —
 * remains.
 *
 * Non-throwing on a missing table: this runs after a deletion that already committed.
 */
export async function retireReviewForStudyThreadEntry(
  userId: string,
  studyThreadEntryId: string,
  now: Date = new Date(),
): Promise<void> {
  const anchored = await db
    .select({
      id: ReviewItems.id,
      origin: ReviewItems.origin,
      kind: ReviewItems.kind,
      scriptureReference: ReviewItems.scriptureReference,
    })
    .from(ReviewItems)
    .where(
      and(
        eq(ReviewItems.userId, userId),
        eq(ReviewItems.studyThreadEntryId, studyThreadEntryId),
        inArray(ReviewItems.status, ['active', 'paused']),
      ),
    );
  if (!anchored.length) return;

  const archive: string[] = [];
  const unlink: string[] = [];
  for (const item of anchored) {
    if (item.origin !== 'engine') {
      archive.push(item.id);
      continue;
    }
    const at = item.kind === 'verse' && item.scriptureReference ? lastVerseOf(item.scriptureReference) : null;
    let remains = false;
    if (at) {
      const [covering, citing] = await Promise.all([
        loadCoveringMarks(userId, at, { excludeId: studyThreadEntryId }).catch(() => []),
        loadNoteIdsCitingPassage(userId, at).catch(() => []),
      ]);
      remains = covering.length > 0 || citing.length > 0;
    }
    (remains ? unlink : archive).push(item.id);
  }

  if (archive.length) {
    await db
      .update(ReviewItems)
      .set({ status: 'archived', updatedAt: now })
      .where(and(eq(ReviewItems.userId, userId), inArray(ReviewItems.id, archive)));
  }
  if (unlink.length) {
    await db
      .update(ReviewItems)
      .set({ studyThreadEntryId: null, updatedAt: now })
      .where(and(eq(ReviewItems.userId, userId), inArray(ReviewItems.id, unlink)));
  }
}


// ─── The sample: one marked question for an account without Review ───────────────

/**
 * See `src/utils/review-sample.ts` for what the sample is and is not. This is the I/O half:
 * which passages the reader has been around, and the text of the one chosen. Nothing is written.
 */
export async function buildReviewSample(
  userId: string,
  dayKey: string,
  translation = 'NET',
  kind: SampleExercise = DEFAULT_SAMPLE_EXERCISE,
): Promise<{
  reference: string;
  source: SampleSource;
  translation: string;
  exercise: ReviewSampleExercise;
  /** Which of the four this verse can carry, so the chips only offer what will build. */
  available: SampleExercise[];
} | null> {
  const seed = sampleSeed(userId, dayKey);
  const own = await listUserVerseReferences(userId, '');
  /*
   * Start at the day's pick, then walk the rest of their passages.
   *
   * Both halves matter. The walk is why a verse too short to hide anything in falls through to
   * another of theirs rather than straight to the well-known list. Starting at a seeded offset
   * is what makes it a different verse each morning — `pickSampleReference` has rotated by the
   * day for a while and says so in its docblock, but this caller never used it that way: it
   * mapped `own` in storage order and took the first that worked, so a free reader with any
   * passage at all met the same verse every day with only the blanks moving. That is a poor
   * argument for a feature whose whole claim is that it varies what it asks.
   */
  const start = own.length ? seededIndex(seed, own.length) : 0;
  const ordered = own.length ? [...own.slice(start), ...own.slice(0, start)] : [];
  const candidates: ReviewSampleSpec[] = ordered.map((reference) => ({ reference, source: 'yours' }));
  candidates.push(pickSampleReference({ ownReferences: [], seed }));
  for (const candidate of candidates) {
    const material = await loadSampleMaterial(candidate.reference, translation);
    if (!material) continue;
    const available = availableSampleExercises(material, seed);
    if (!available.length) continue;
    /*
     * A verse that cannot carry the chosen exercise falls back to one it can, rather than to no
     * question at all. The response says which are available, so the chips can grey out the rest
     * and the card can show what it actually got.
     */
    const chosen = available.includes(kind) ? kind : available[0];
    const exercise = buildSampleExercise(material, seed, chosen);
    if (!exercise) continue;
    return {
      reference: candidate.reference,
      source: candidate.source,
      translation,
      exercise,
      available,
    };
  }
  return null;
}

/**
 * The verse the sample asks about, plus what "what follows" needs.
 *
 * The translation was ignored here until now: the card has shown a picker since it shipped and
 * sent the chosen translation on both requests, and both ends hard-coded NET — so the verse on
 * screen was NET whatever the label beside it said.
 */
async function loadSampleMaterial(
  reference: string,
  translation: string,
): Promise<(SampleMaterial & { html: string }) | null> {
  const html = await fetchVerseText(reference, translation);
  if (!html) return null;
  const next = nextVerseAddress(reference);
  const [nextHtml, neighbourHtml] = await Promise.all([
    next ? fetchVerseText(formatVerseAddress(next), translation) : Promise.resolve(''),
    Promise.all(
      neighbourVerseAddresses(reference, SAMPLE_NEXT_NEIGHBOURS).map((address) =>
        fetchVerseText(formatVerseAddress(address), translation),
      ),
    ),
  ]);
  return {
    html,
    text: stripHtml(html),
    nextText: nextHtml ? stripHtml(nextHtml) : null,
    neighbourTexts: neighbourHtml.filter(Boolean).map((entry) => stripHtml(entry)),
  };
}

/** Enough that "what follows" has three wrong answers from the same chapter. */
const SAMPLE_NEXT_NEIGHBOURS = 5;

/** Mark the sample against the same question the page was shown; the verse comes back with it. */
export async function gradeReviewSample(
  userId: string,
  dayKey: string,
  answer: SampleAnswer,
  translation = 'NET',
  kind: SampleExercise = DEFAULT_SAMPLE_EXERCISE,
): Promise<{ correct: boolean; reference: string; verseText: string } | null> {
  const sample = await buildReviewSample(userId, dayKey, translation, kind);
  if (!sample) return null;
  const material = await loadSampleMaterial(sample.reference, translation);
  if (!material) return null;
  return {
    // `sample.exercise.kind` rather than `kind`: a verse that could not carry the chosen
    // exercise was shown a different one, and the answer must be marked against what was asked.
    correct: gradeSampleAnswer(material, sampleSeed(userId, dayKey), sample.exercise.kind, answer),
    reference: sample.reference,
    /*
     * "What follows" is the one exercise whose truth is not this verse: the reader was asked
     * which verse comes after it, so showing this one back would answer a different question.
     */
    verseText: sample.exercise.kind === 'next' ? await nextVerseHtml(sample.reference, translation) : material.html,
  };
}

async function nextVerseHtml(reference: string, translation: string): Promise<string> {
  const next = nextVerseAddress(reference);
  if (!next) return '';
  return (await fetchVerseText(formatVerseAddress(next), translation)) || '';
}
