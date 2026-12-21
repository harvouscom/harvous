/**
 * Writes a `.leaf` file: Interleaf's open, plain-text format for notes that live on verses.
 * Spec: https://github.com/dpshde/interleaf/blob/main/SPEC.md (Part I, `v1.0-rc1`).
 *
 * This is our own writer, on purpose. The spec asks independent writers for canonical syntax and
 * nothing else, which is a few dozen lines; Interleaf's engine is a WASM bundle that has no
 * business in our server or our SPA. It is a devDependency, and the tests run every document
 * built here back through it, so a drift between the two fails there rather than in someone's file.
 *
 * Everything in a `.leaf` file hangs off a passage. A note that names no verse has nowhere to go,
 * and a locked note is ciphertext to the server, so both are left out and *counted*: the caller is
 * expected to tell the reader, because a download that quietly drops notes looks complete.
 *
 * Pure: no DB, no clock, no timezone. Dates arrive as `YYYY-MM-DD` strings.
 */
// @ts-expect-error no types available for turndown
import TurndownService from 'turndown';
import bibleChaptersData from '../data/bible-chapters.json';
import { htmlToPlainText } from './html-to-markdown';
import type { LeafSummary } from './leaf-summary';
import { detectScriptureReferences, parseScriptureReference, parseVerseGroups } from './scripture-detector';
import { isStudyHighlightAccentKey, type StudyHighlightAccentKey } from './study-highlight-accents';

// ─── References ──────────────────────────────────────────────────────────────

/** Canonical Harvous book name → USFM code, in the order `.leaf` files sort (Genesis first). */
const LEAF_BOOK_CODES: Record<string, string> = {
  Genesis: 'GEN', Exodus: 'EXO', Leviticus: 'LEV', Numbers: 'NUM', Deuteronomy: 'DEU',
  Joshua: 'JOS', Judges: 'JDG', Ruth: 'RUT', '1 Samuel': '1SA', '2 Samuel': '2SA',
  '1 Kings': '1KI', '2 Kings': '2KI', '1 Chronicles': '1CH', '2 Chronicles': '2CH',
  Ezra: 'EZR', Nehemiah: 'NEH', Esther: 'EST', Job: 'JOB', Psalms: 'PSA', Proverbs: 'PRO',
  Ecclesiastes: 'ECC', 'Song of Solomon': 'SNG', Isaiah: 'ISA', Jeremiah: 'JER',
  Lamentations: 'LAM', Ezekiel: 'EZK', Daniel: 'DAN', Hosea: 'HOS', Joel: 'JOL', Amos: 'AMO',
  Obadiah: 'OBA', Jonah: 'JON', Micah: 'MIC', Nahum: 'NAM', Habakkuk: 'HAB', Zephaniah: 'ZEP',
  Haggai: 'HAG', Zechariah: 'ZEC', Malachi: 'MAL', Matthew: 'MAT', Mark: 'MRK', Luke: 'LUK',
  John: 'JHN', Acts: 'ACT', Romans: 'ROM', '1 Corinthians': '1CO', '2 Corinthians': '2CO',
  Galatians: 'GAL', Ephesians: 'EPH', Philippians: 'PHP', Colossians: 'COL',
  '1 Thessalonians': '1TH', '2 Thessalonians': '2TH', '1 Timothy': '1TI', '2 Timothy': '2TI',
  Titus: 'TIT', Philemon: 'PHM', Hebrews: 'HEB', James: 'JAS', '1 Peter': '1PE',
  '2 Peter': '2PE', '1 John': '1JN', '2 John': '2JN', '3 John': '3JN', Jude: 'JUD',
  Revelation: 'REV',
  Tobit: 'TOB', Judith: 'JDT', Wisdom: 'WIS', Sirach: 'SIR', Baruch: 'BAR',
  'Prayer of Azariah': 'S3Y', '1 Maccabees': '1MA', '2 Maccabees': '2MA',
};

/** Harvous files Susanna and Bel as Daniel 13 and 14; `.leaf` keeps them as books of their own. */
const DANIEL_ADDITIONS: Record<number, string> = { 13: 'SUS', 14: 'BEL' };

/**
 * Verse counts per chapter in `.leaf`'s one numbering (`v11n eng`). The 66 books match ours
 * exactly. The deuterocanon does not: ours keeps the longer of NABRE's and DRB's numbering, so
 * Sirach 1:35 is a verse here and an error there.
 */
const DEUTEROCANON_VERSE_COUNTS: Record<string, number[]> = {
  TOB: [22, 14, 17, 21, 21, 17, 18, 21, 6, 13, 19, 22, 18, 15],
  JDT: [16, 28, 10, 15, 24, 21, 32, 36, 14, 23, 23, 20, 20, 19, 13, 25],
  WIS: [16, 24, 19, 20, 23, 25, 30, 21, 18, 21, 26, 27, 19, 31, 19, 29, 21, 25, 22],
  SIR: [
    30, 18, 31, 31, 15, 37, 36, 19, 18, 31, 34, 18, 26, 27, 20, 30, 32, 33, 30, 32, 28, 27, 27, 34, 26, 29,
    30, 26, 28, 25, 31, 24, 31, 26, 20, 26, 31, 34, 35, 30, 23, 25, 33, 23, 26, 20, 25, 25, 16, 29, 30,
  ],
  BAR: [21, 35, 37, 37, 9, 73],
  S3Y: [68],
  SUS: [64],
  BEL: [42],
  '1MA': [64, 70, 60, 61, 68, 63, 50, 32, 73, 89, 74, 53, 53, 49, 41, 24],
  '2MA': [36, 32, 40, 50, 27, 31, 42, 36, 29, 38, 38, 45, 26, 46, 39],
};

const verseCounts = new Map<string, number[]>(Object.entries(DEUTEROCANON_VERSE_COUNTS));
for (const row of bibleChaptersData as Array<{ book: string; chapter: number; endVerse: number }>) {
  const code = LEAF_BOOK_CODES[row.book];
  if (!code) continue;
  if (!verseCounts.has(code)) verseCounts.set(code, []);
  verseCounts.get(code)![row.chapter - 1] = row.endVerse;
}

const LEAF_BOOK_ORDER = new Map(
  [...Object.values(LEAF_BOOK_CODES).slice(0, 66), 'TOB', 'JDT', 'WIS', 'SIR', 'BAR', 'S3Y', 'SUS', 'BEL', '1MA', '2MA'].map(
    (code, index) => [code, index] as const,
  ),
);

interface LeafPassage {
  book: string;
  chapter: number;
  /** Null for a whole chapter. */
  verse: number | null;
  endChapter: number;
  endVerse: number | null;
}

function passageToRef(p: LeafPassage): string {
  if (p.verse === null) {
    return p.endChapter === p.chapter ? `${p.book}.${p.chapter}` : `${p.book}.${p.chapter}-${p.endChapter}`;
  }
  if (p.endChapter !== p.chapter) return `${p.book}.${p.chapter}.${p.verse}-${p.endChapter}.${p.endVerse}`;
  return p.endVerse === p.verse
    ? `${p.book}.${p.chapter}.${p.verse}`
    : `${p.book}.${p.chapter}.${p.verse}-${p.endVerse}`;
}

function verseExists(book: string, chapter: number, verse: number): boolean {
  return verse >= 1 && verse <= (verseCounts.get(book)?.[chapter - 1] ?? 0);
}

function chapterExists(book: string, chapter: number): boolean {
  return verseCounts.get(book)?.[chapter - 1] !== undefined;
}

/** Every passage a Harvous reference names, or none when `.leaf` has no address for it. */
function parsePassages(reference: string): LeafPassage[] {
  const parsed = parseScriptureReference(reference);
  if (!parsed) return [];

  let book = LEAF_BOOK_CODES[parsed.book];
  let chapter = parsed.chapter;
  if (book === 'DAN' && DANIEL_ADDITIONS[chapter]) {
    if (parsed.endChapter && parsed.endChapter !== chapter) return [];
    book = DANIEL_ADDITIONS[chapter];
    chapter = 1;
  }
  if (!book || !chapterExists(book, chapter)) return [];

  if (!reference.includes(':')) {
    // "Romans 5-8" is chapters, which the detector reads as verses of the first one.
    const range = reference.match(/(\d+)\s*[-–—]\s*(\d+)\s*$/);
    const endChapter = range && Number(range[1]) === chapter ? Number(range[2]) : chapter;
    if (endChapter < chapter || !chapterExists(book, endChapter)) return [];
    return [{ book, chapter, verse: null, endChapter, endVerse: null }];
  }

  if (parsed.endChapter && parsed.endChapter !== chapter && Array.isArray(parsed.verse)) {
    const [verse, endVerse] = parsed.verse;
    if (!verseExists(book, chapter, verse) || !verseExists(book, parsed.endChapter, endVerse)) return [];
    return [{ book, chapter, verse, endChapter: parsed.endChapter, endVerse }];
  }

  const groups = parseVerseGroups(reference);
  const inBounds = groups.every(
    ({ start, end }) => start <= end && verseExists(book, chapter, start) && verseExists(book, chapter, end),
  );
  if (!inBounds) return [];
  return groups.map(({ start, end }) => ({ book, chapter, verse: start, endChapter: chapter, endVerse: end }));
}

/** `Romans 8:1-4,9` → `['ROM.8.1-4', 'ROM.8.9']`. Empty when `.leaf` can't address it. */
export function referenceToLeafRefs(reference: string): string[] {
  return parsePassages(reference).map(passageToRef);
}

function comparePassages(a: LeafPassage, b: LeafPassage): number {
  return (
    LEAF_BOOK_ORDER.get(a.book)! - LEAF_BOOK_ORDER.get(b.book)! ||
    a.chapter - b.chapter ||
    (a.verse ?? 0) - (b.verse ?? 0) ||
    a.endChapter - b.endChapter ||
    (a.endVerse ?? 0) - (b.endVerse ?? 0)
  );
}

// ─── Text ────────────────────────────────────────────────────────────────────

/** A quoted string on one line: titles and highlighted phrases. */
function quote(text: string): string {
  return `"${text.replace(/\s+/g, ' ').trim().replace(/[\\"]/g, '\\$&')}"`;
}

/**
 * `by human:<name>`. The header is mandatory, so an account with no name still needs one. Names
 * hold letters, digits and a little punctuation; a single bad character voids the whole file.
 */
function authorActor(name: string): string {
  const clean = name
    .normalize('NFC')
    .replace(/[^\p{Alphabetic}\p{N}\s.,&'’_-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(clean)) return 'human:me';
  return /^[A-Za-z0-9._-]+$/.test(clean) ? `human:${clean}` : `human:${quote(clean)}`;
}

/** `Holy Spirit` → `holy-spirit`. Null when nothing legal survives: tags are ASCII and start with a letter. */
function tagSlug(name: string): string | null {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return /^[a-z][a-z0-9_-]*$/.test(slug) ? slug : null;
}

/**
 * Note HTML → the plain text a `.leaf` note holds. Bodies are verbatim there, so unlike our
 * Markdown export nothing is backslash-escaped: `[x]` stays `[x]`, not `\[x\]`.
 */
const turndown = (() => {
  const svc = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', br: '' });
  svc.escape = (text: string) => text;
  svc.addRule('scripturePill', {
    filter: (node: HTMLElement) => node.nodeName === 'SPAN' && node.classList.contains('scripture-pill'),
    replacement: (_content: string, node: HTMLElement) => {
      const label = (node.textContent || '').trim();
      const refs = referenceToLeafRefs(node.getAttribute('data-scripture-reference') || label);
      return refs.length > 0 ? refs.map((ref) => `[[${ref}]]`).join(', ') : label;
    },
  });
  // Turndown's own rule pads the marker ("-   item"), which reads as odd spacing in a plain file.
  svc.addRule('listItem', {
    filter: 'li',
    replacement: (content: string, node: HTMLElement) => {
      const parent = node.parentNode as HTMLElement | null;
      const start = Number(parent?.getAttribute?.('start') || 1);
      const marker =
        parent?.nodeName === 'OL' ? `${start + Array.prototype.indexOf.call(parent.children, node)}. ` : '- ';
      const body = content.trim().replace(/\n{2,}/g, '\n').replace(/\n/g, `\n${' '.repeat(marker.length)}`);
      return `${marker}${body}${node.nextSibling ? '\n' : ''}`;
    },
  });
  // A picture has no home in a text file, and its URL is behind the reader's sign-in.
  svc.addRule('image', { filter: 'img', replacement: () => '' });
  return svc;
})();

function cleanLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    // Anything else in this range would break the line grammar or a text editor.
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/[\u00a0\t]/g, ' ')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
    .split('\n');
}

function htmlToLeafText(html: string): string {
  return html.trim() ? cleanLines(turndown.turndown(html)).join('\n') : '';
}

/** Letters only, so verse numbers, quotes and markup don't make the same verse look different. */
function lettersOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}]+/gu, '');
}

// ─── Document ────────────────────────────────────────────────────────────────

/** Color for color; `neutral` is a highlight with none, which is what an underline is. */
const ACCENT_TO_MARK: Record<StudyHighlightAccentKey, string> = {
  warmAmber: 'gold',
  skyBlue: 'blue',
  violet: 'purple',
  mintGreen: 'green',
  coralRose: 'pink',
  neutral: 'underline',
};

export interface LeafNoteInput {
  id: string;
  title: string | null;
  html: string;
  locked: boolean;
  /** Folder names and tag names together; both become tags. */
  labels: string[];
  date: string | null;
  /** Set on a scripture note: the passage it is, and the Bible text it was created with. */
  scripture?: { reference: string; originalText: string } | null;
  /** Harvous made this note itself, to back a scripture pill. */
  addedByHarvous?: boolean;
}

export interface LeafHighlightInput {
  kind: string;
  parentNoteId: string | null;
  accent: string | null;
  scriptureReference: string | null;
  translation: string | null;
  /** The highlighted words, only when the highlight covers part of the passage. */
  phrase: string | null;
  /** What was highlighted in a note's own text. */
  anchorText: string | null;
  annotation: string | null;
  date: string | null;
}

export interface LeafReadingInput {
  book: string;
  chapter: number;
  translation: string | null;
  date: string;
}

export interface LeafDocumentInput {
  title: string;
  author: string;
  date: string;
  notes: LeafNoteInput[];
  highlights: LeafHighlightInput[];
  readings: LeafReadingInput[];
}

interface Block {
  passage: LeafPassage;
  marks: string[];
  notes: string[];
  /** Translation (or '') → dates read. */
  reads: Map<string, Set<string>>;
}

function metadata(date: string | null, translation?: string | null): string {
  const tr = translation?.trim().toUpperCase() ?? '';
  const parts = [date ? `date ${date}` : '', /^[A-Z0-9_-]{2,12}$/.test(tr) ? `tr ${tr}` : ''].filter(Boolean);
  return parts.length > 0 ? ` [${parts.join(', ')}]` : '';
}

/** A `note:` statement. Labels that can't be tags go in the text rather than going missing. */
function noteStatement(text: string, labels: string[], date: string | null): string {
  const tags = new Set<string>();
  const untaggable: string[] = [];
  for (const label of labels) {
    const slug = tagSlug(label);
    if (slug) tags.add(`#${slug}`);
    else if (label.trim()) untaggable.push(label.trim());
  }
  const body = untaggable.length > 0 ? `${text}\n\nTags: ${untaggable.join(', ')}` : text;
  const head = ['  note:', ...[...tags].sort()].join(' ') + metadata(date);
  return [head, ...cleanLines(body).map((line) => (line ? `    ${line}` : ''))].join('\n');
}

/** Where a note belongs: the passage it is about, by the strongest claim it makes. */
function findNotePassage(note: LeafNoteInput): LeafPassage | null {
  const candidates = function* (): Generator<string> {
    if (note.scripture) yield note.scripture.reference;
    for (const found of detectScriptureReferences(note.title ?? '')) yield found.reference;
    for (const pill of note.html.matchAll(/data-scripture-reference="([^"]+)"/g)) yield htmlToPlainText(pill[1]);
    for (const found of detectScriptureReferences(htmlToPlainText(note.html))) yield found.reference;
  };
  for (const reference of candidates()) {
    const [passage] = parsePassages(reference);
    if (passage) return passage;
    // A verse outside `.leaf`'s numbering is still in a chapter it knows. Good enough to file a
    // note under; not good enough for a highlight, which would then color the whole chapter.
    const [chapter] = reference.includes(':') ? parsePassages(reference.slice(0, reference.indexOf(':'))) : [];
    if (chapter) return chapter;
  }
  return null;
}

export function buildLeafDocument(input: LeafDocumentInput): { content: string; summary: LeafSummary } {
  const blocks = new Map<string, Block>();
  const blockFor = (passage: LeafPassage): Block => {
    const ref = passageToRef(passage);
    let block = blocks.get(ref);
    if (!block) blocks.set(ref, (block = { passage, marks: [], notes: [], reads: new Map() }));
    return block;
  };

  const summary: LeafSummary = {
    notes: 0,
    highlights: 0,
    leftOut: { noVerse: 0, locked: 0, verseOnly: 0, highlights: 0 },
  };
  const lockedIds = new Set(input.notes.filter((note) => note.locked).map((note) => note.id));
  const annotationsByNote = new Map<string, string[]>();

  for (const highlight of input.highlights) {
    const annotation = cleanLines(highlight.annotation?.trim() ?? '').join('\n');
    const inLockedNote = highlight.parentNoteId !== null && lockedIds.has(highlight.parentNoteId);

    if (highlight.kind === 'scriptureLink') {
      const passages = inLockedNote ? [] : parsePassages(highlight.scriptureReference ?? '');
      if (passages.length === 0) {
        summary.leftOut.highlights++;
        continue;
      }
      const accent = isStudyHighlightAccentKey(highlight.accent) ? highlight.accent : 'warmAmber';
      const phrase = highlight.phrase?.trim() ? ` ${quote(highlight.phrase)}` : '';
      const mark = `  mark ${ACCENT_TO_MARK[accent]}${phrase}${metadata(highlight.date, highlight.translation)}`;
      // Words picked out of a split passage could sit in either half, so they get the whole span.
      const targets = phrase ? [{ ...passages[0], endVerse: passages[passages.length - 1].endVerse }] : passages;
      for (const passage of targets) blockFor(passage).marks.push(mark);
      if (annotation) blockFor(targets[0]).notes.push(noteStatement(annotation, [], highlight.date));
      summary.highlights++;
    } else if (highlight.kind === 'miniNote' && highlight.parentNoteId && annotation && !inLockedNote) {
      // The color on a note's own words has nowhere to go, but what was written about them does.
      const about = highlight.anchorText?.replace(/\s+/g, ' ').trim();
      const line = `- ${about ? `On “${about}”: ` : ''}${annotation.replace(/\n/g, '\n  ')}`;
      if (!annotationsByNote.has(highlight.parentNoteId)) annotationsByNote.set(highlight.parentNoteId, []);
      annotationsByNote.get(highlight.parentNoteId)!.push(line);
    }
  }

  for (const note of input.notes) {
    if (note.locked) {
      summary.leftOut.locked++;
      continue;
    }
    const annotations = annotationsByNote.get(note.id) ?? [];
    let body = htmlToLeafText(note.html);
    const title = note.title?.replace(/\s+/g, ' ').trim() ?? '';

    if (note.scripture) {
      const letters = lettersOf(htmlToPlainText(note.html));
      const bibleTextOnly =
        letters === lettersOf(note.scripture.originalText) || letters === lettersOf(note.scripture.reference);
      if (bibleTextOnly) body = '';
      if (!body && annotations.length === 0) {
        // The ones Harvous made are bookkeeping behind a pill; nobody would miss them.
        if (!note.addedByHarvous) summary.leftOut.verseOnly++;
        continue;
      }
    }
    if (!body && !title && annotations.length === 0) continue;

    const passage = findNotePassage(note);
    if (!passage) {
      summary.leftOut.noVerse++;
      continue;
    }
    const heading = title && title !== note.scripture?.reference ? `**${title}**` : '';
    const text = [heading, body, annotations.join('\n')].filter(Boolean).join('\n\n');
    blockFor(passage).notes.push(noteStatement(text, note.labels, note.date));
    summary.notes++;
  }

  for (const reading of input.readings) {
    const [passage] = parsePassages(`${reading.book} ${reading.chapter}`);
    if (!passage) continue;
    const { reads } = blockFor(passage);
    const translation = reading.translation ?? '';
    if (!reads.has(translation)) reads.set(translation, new Set());
    reads.get(translation)!.add(reading.date);
  }

  const header = [
    `title ${quote(input.title)}`,
    'v11n eng',
    `by ${authorActor(input.author)}`,
    `date ${input.date}`,
  ].join('\n');
  const body = [...blocks.values()]
    .sort((a, b) => comparePassages(a.passage, b.passage))
    .map((block) =>
      [
        `@${passageToRef(block.passage)}`,
        // The same verse highlighted in the reader and in a note's scripture card is one highlight.
        ...new Set(block.marks),
        ...block.notes,
        ...[...block.reads].map(
          ([translation, dates]) => `  read ${[...dates].sort().join(', ')}${metadata(null, translation)}`,
        ),
      ].join('\n'),
    );

  return { content: `${[header, ...body].join('\n\n')}\n`, summary };
}
