/**
 * Turns a Harvous library into a `.leaf` document: Interleaf's open, plain-text format for notes
 * that live on verses. Spec: https://github.com/dpshde/interleaf/blob/main/SPEC.md
 *
 * What is ours here is deciding *what* to say: which passage a note is about, which words are the
 * reader's, who wrote it. *How* to say it belongs to the `interleaf` package: this builds the same
 * structured records its parser returns, and the package writes, orders and checks the file.
 *
 * Everything in a `.leaf` file hangs off a passage. A note that names no verse has nowhere to go
 * (Interleaf's `:::` drafts carry a warning, and a file from us should open with none), and a
 * locked note is ciphertext to the server. Those are left out and *counted*: the caller tells the
 * reader, because a download that quietly drops notes looks complete.
 */
// @ts-expect-error no types available for turndown
import TurndownService from 'turndown';
import type { Artifact, Blame, InterleafEngine, MarkStyle } from 'interleaf';
import { BIBLE_STUDY_KEYWORDS } from '../../src/utils/bible-study-keywords';
import { htmlToPlainText } from '../../src/utils/html-to-markdown';
import type { LeafSummary } from '../../src/utils/leaf-summary';
import { detectScriptureReferences, parseScriptureReference } from '../../src/utils/scripture-detector';
import { isServerAutoUntitledNoteTitle } from '../../src/utils/server-auto-untitled-note-display';
import { isStudyHighlightAccentKey, type StudyHighlightAccentKey } from '../../src/utils/study-highlight-accents';

// ─── Input ───────────────────────────────────────────────────────────────────

export interface LeafLabel {
  name: string;
  /** Harvous attached it, not the reader. */
  auto: boolean;
  /** The kind of tag, as `Tags.category` has it. Null for folders. */
  category: string | null;
}

export interface LeafNoteInput {
  id: string;
  title: string | null;
  html: string;
  locked: boolean;
  /** Folders and tags together; both become tags. */
  labels: LeafLabel[];
  date: string | null;
  /** For telling copies of one source apart: when this row was made, and whether it was changed since. */
  createdAt: number;
  editedSinceCreated: boolean;
  /** Set on a scripture note: the passage it is, and the Bible text it was created with. */
  scripture?: { reference: string; originalText: string } | null;
  /** Harvous made this note itself, to back a scripture pill. */
  addedByHarvous?: boolean;
  /** Who wrote it, when that is not the reader: Harvous, or another person (by name, if known). */
  writtenBy?: { harvous: true } | { name: string } | null;
  /** The listing or note this is a copy of. Two copies of one source are one note. */
  copiedFrom?: string | null;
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

/** A passage in both vocabularies: ours, to look up Bible text, and Interleaf's canonical ref. */
export interface LeafPassage {
  ref: string;
  book: string;
  chapter: number;
  /** Null for whole chapters. */
  verse: number | null;
  endChapter: number;
  endVerse: number | null;
}

/** For each passage's `ref`, the text of its verses in order, once per translation. */
export type LoadBibleText = (passages: LeafPassage[]) => Promise<Map<string, string[][]>>;

// ─── References ──────────────────────────────────────────────────────────────

/** Harvous files Susanna and Bel as Daniel 13 and 14; Interleaf keeps them as books of their own. */
const DANIEL_ADDITIONS: Record<number, string> = { 13: 'SUS', 14: 'BEL' };

/**
 * Every passage a Harvous reference names, or none when Interleaf has no address for it (its canon
 * has one numbering, so Sirach 1:35 is a verse in our NABRE and an error there).
 *
 * Our detector settles the book, in the name our Bible text is stored under. `parseRef` settles
 * everything after it, bounds included.
 */
export function parsePassages(leaf: InterleafEngine, reference: string): LeafPassage[] {
  const parsed = parseScriptureReference(reference);
  const numbers = reference.match(/\d+(?:\s*[:,\-–—]\s*\d+)*\s*$/)?.[0].replace(/\s+/g, '');
  if (!parsed || !numbers) return [];

  const addition = parsed.book === 'Daniel' ? DANIEL_ADDITIONS[parsed.chapter] : undefined;
  const [first, ...rest] = numbers.split(',');
  const colon = first.indexOf(':');
  const chapter = colon === -1 ? first : first.slice(0, colon);
  // "26:6-13,17-30" is one reference to us and two to Interleaf.
  const segments = [first, ...rest.map((group) => `${chapter}:${group}`)];

  const passages: LeafPassage[] = [];
  for (const segment of segments) {
    const ref = leaf.parseRef(
      addition ? `${addition} ${segment.replace(/^\d+/, '1')}` : `${parsed.book} ${segment}`,
    );
    if (!ref || ref.chapter === null) return [];
    const shift = addition ? parsed.chapter - 1 : 0;
    passages.push({
      ref: ref.canonical,
      book: parsed.book,
      chapter: ref.chapter + shift,
      verse: ref.verseStart,
      endChapter: (ref.endChapter ?? ref.chapter) + shift,
      endVerse: ref.verseEnd ?? ref.verseStart,
    });
  }
  return passages;
}

/** The passage a note is about, by the strongest claim it makes: its title, its pills, its text. */
function findNotePassage(leaf: InterleafEngine, note: LeafNoteInput): LeafPassage | null {
  const candidates = function* (): Generator<string> {
    if (note.scripture) yield note.scripture.reference;
    for (const found of detectScriptureReferences(note.title ?? '')) yield found.reference;
    for (const pill of note.html.matchAll(/data-scripture-reference="([^"]+)"/g)) yield htmlToPlainText(pill[1]);
    for (const found of detectScriptureReferences(htmlToPlainText(note.html))) yield found.reference;
  };
  for (const reference of candidates()) {
    const [passage] = parsePassages(leaf, reference);
    if (passage) return passage;
    // A verse outside Interleaf's numbering is still in a chapter it knows. Good enough to file a
    // note under; not good enough for a highlight, which would then color the whole chapter.
    const [chapter] = reference.includes(':')
      ? parsePassages(leaf, reference.slice(0, reference.indexOf(':')))
      : [];
    if (chapter) return chapter;
  }
  return null;
}

// ─── Prose ───────────────────────────────────────────────────────────────────

/** Text as the reader left it, minus the two characters link tokens are made of. */
const own = (text: string | null | undefined): string => (text ?? '').replace(/[\uE000\uE001]/g, '');

/** Letters only, so verse numbers, quotes and markup don't make the same words look different. */
function lettersOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}]+/gu, '');
}

/**
 * Prose on its way to a note body. Links are held aside as private-use tokens while the text around
 * them is cleaned, so nothing re-reads "Romans 5:1" inside a link it has already made.
 */
class Prose {
  private readonly links: Array<{ ref: string; label: string }> = [];

  constructor(
    private readonly leaf: InterleafEngine,
    /** The passage the note sits on. A link to it says nothing, and would crowd `links =` queries. */
    private readonly anchor: string,
  ) {}

  link(reference: string, label: string): string {
    const refs = parsePassages(this.leaf, reference);
    if (refs.length === 0) return label;
    if (refs.length === 1) return this.token(refs[0].ref, label);
    return refs.map(({ ref }) => this.token(ref, this.leaf.humanRefLabel(ref))).join(', ');
  }

  private token(ref: string, label: string): string {
    return `\uE000${this.links.push({ ref, label }) - 1}\uE001`;
  }

  /** Link what was typed as plain text, and close up ranges a pill cut short ("[Romans 5:1]-11"). */
  linkText(text: string): string {
    let out = text.replace(/\uE000(\d+)\uE001[-–—](\d+(?::\d+)?)(?![\d:])/g, (whole, index, end) => {
      const { ref, label } = this.links[Number(index)];
      const range = ref.includes('-') ? null : this.leaf.parseRef(`${ref}-${end.replace(':', '.')}`);
      return range ? this.token(range.canonical, `${label}-${end}`) : whole;
    });
    // The detector reports each passage once and hides a chapter behind its own verses, so what it
    // left unsaid turns up on the next pass, when the ones it did report are tokens.
    for (let pass = 0; pass < 6; pass++) {
      const before = out;
      const found = detectScriptureReferences(out).map(({ reference }) => reference.trim());
      for (const reference of found.sort((a, b) => b.length - a.length)) {
        const literal = reference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{N}:])`, 'gu'), (typed) =>
          this.link(typed, typed),
        );
      }
      if (out === before) break;
    }
    return out;
  }

  /** The other passages this text links to. */
  targets(text: string): string[] {
    const refs = [...text.matchAll(/\uE000(\d+)\uE001/g)].map((match) => this.links[Number(match[1])].ref);
    return [...new Set(refs)].filter((ref) => ref !== this.anchor);
  }

  /** Tokens → `[[REF]]`, except the note's own passage, which goes back to being words. */
  render(text: string): string {
    return text
      .split('\n')
      .filter((line) => !/\uE000/.test(line) || hasWords(line) || this.targets(line).length > 0)
      .join('\n')
      .replace(/(?<=[^\s([{“‘"'\-–—/*])\uE000/g, ' \uE000')
      .replace(/\uE001(?=[\p{L}\p{N}(\uE000])/gu, '\uE001 ')
      .replace(/\uE000(\d+)\uE001/g, (_token, index) => {
        const { ref, label } = this.links[Number(index)];
        return ref === this.anchor ? label : `[[${ref}]]`;
      });
  }
}

/** Whether text says anything once its links are taken out. */
function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text.replace(/\uE000\d+\uE001/g, ''));
}

const tokenFor = { current: null as Prose | null };

/** HTML → Markdown, with the few things Turndown would mangle handled here. */
const turndown = (() => {
  const svc = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*', br: '', hr: '' });
  // Bodies are verbatim in `.leaf`: `[x]` stays `[x]`, not `\[x\]`.
  svc.escape = (text: string) => text;
  svc.addRule('scripturePill', {
    filter: (node: HTMLElement) => node.nodeName === 'SPAN' && node.classList.contains('scripture-pill'),
    replacement: (_content: string, node: HTMLElement) => {
      const label = (node.textContent || '').replace(/\s+/g, ' ').trim();
      return tokenFor.current!.link(node.getAttribute('data-scripture-reference') || label, label);
    },
  });
  // "¹The Lord" pastes as "1The Lord".
  svc.addRule('verseNumber', { filter: 'sup', replacement: (content: string) => ` ${content.trim()} ` });
  svc.addRule('listItem', {
    filter: 'li',
    replacement: (content: string, node: HTMLElement) => {
      const list = node.parentNode as HTMLElement | null;
      // Only `-` lists exist, so a numbered one keeps its numbers as words.
      const number =
        list?.nodeName === 'OL'
          ? `${Number(list.getAttribute('start') || 1) + Array.prototype.indexOf.call(list.children, node)}. `
          : '';
      const [first = '', ...rest] = content.split('\n').filter((line) => line.trim());
      const lines = [`- ${number}${first.trim()}`];
      for (const line of rest) {
        if (/^\s*- /.test(line)) lines.push(`  ${line}`);
        else lines[lines.length - 1] += ` ${line.trim()}`;
      }
      return `${lines.join('\n')}${node.nextSibling ? '\n' : ''}`;
    },
  });
  svc.addRule('tableCell', { filter: ['td', 'th'], replacement: (content: string) => `${content.trim()} ` });
  svc.addRule('tableRow', { filter: 'tr', replacement: (content: string) => `\n${content.trim()}\n` });
  svc.addRule('code', { filter: ['code', 'pre'], replacement: (content: string) => content });
  // A picture has no home in a text file, and its URL is behind the reader's sign-in.
  svc.addRule('image', { filter: 'img', replacement: () => '' });
  return svc;
})();

/**
 * Markdown → the prose Interleaf notes hold: paragraphs, `-` bullets, italic, bold, `[[REF]]` and
 * bare URLs. Runs on the text rather than in Turndown's rules so that Markdown the reader typed or
 * pasted as plain text comes out the same way.
 */
function toLeafProse(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    // Anything else in this range would break the line grammar or a text editor.
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/[^\S\n]/g, ' ')
    .split('\n')
    .map((line) => {
      const [, indent, bullet, rest] = line.match(/^( *)([-*•] )?(.*)$/)!;
      let text = rest.trim().replace(/ {2,}/g, ' ');
      while (/^>/.test(text)) text = text.slice(1).trim();
      text = text
        .replace(/\[([^\]]+)\]\(<?(https?:\/\/[^\s)>]+)>?(?: "[^"]*")?\)/g, (_link, label, url) =>
          label === url ? url : `${label} (${url})`,
        )
        .replace(/\[([^\]]+)\]\((?:\/|#|mailto:)[^)]*\)/g, '$1')
        // A verse number glued to its verse, where the paste had no <sup> to say so.
        .replace(/(^|\s)(\d{1,3})(?=[“"‘]?(?:[A-Z][a-z]|[AIO]\s))/g, '$1$2 ');
      const heading = text.match(/^#{1,6}\s+(.*?)[\s#]*$/);
      if (heading) text = heading[1] ? `**${heading[1].replace(/\*\*/g, '')}**` : '';
      if (!bullet) return text;
      return text ? `${' '.repeat(Math.floor(indent.length / 2) * 2)}- ${text}` : '';
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Whether a block is nothing but whole verses of the passage it sits on. */
function isVersePaste(block: string, translations: string[][]): boolean {
  const words = block.replace(/\uE000\d+\uE001/g, '');
  // "… (ESV)" or "… ESV" after the last verse.
  const pasted = [words, words.replace(/[\s([-]*\b[A-Z][A-Z0-9]{1,6}\b[)\].\s]*$/, '')].map(lettersOf);
  return translations.some((verses) => {
    const letters = verses.map(lettersOf).filter(Boolean);
    return letters.some((_verse, start) => {
      let run = '';
      for (let end = start; end < letters.length; end++) {
        run += letters[end];
        if (pasted.includes(run)) return true;
      }
      return false;
    });
  });
}

const WEEKDAY = /^(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+/i;

/** A title worth repeating in the text: not a bare date, not "Untitled Note 3", not the passage itself. */
function headingFrom(leaf: InterleafEngine, title: string | null, anchor: string): string {
  const text = own(title).replace(/\s+/g, ' ').replace(/\*\*/g, '').trim();
  if (!text || isServerAutoUntitledNoteTitle(text)) return '';
  if (leaf.normalizeDate(text.replace(WEEKDAY, ''))) return '';
  const passages = parsePassages(leaf, text);
  if (passages.length === 1 && passages[0].ref === anchor) return '';
  return text;
}

// ─── Tags and people ─────────────────────────────────────────────────────────

const BOOK_NAMES = new Set(
  BIBLE_STUDY_KEYWORDS.filter((keyword) => keyword.category === 'book').map((keyword) => keyword.name.toLowerCase()),
);
/** Tags that name someone or somewhere, which Harvous also picks up from the verses a note links to. */
const ENTITY_CATEGORIES = new Set(['character', 'place']);

/** Null when the tag has no `.leaf` form at all, as when it is only an emoji. */
function leafTag(leaf: InterleafEngine, name: string): string | null {
  // Composed first, as the spec asks of writers: `normalizeTag` leaves a Mac's "é" in two pieces,
  // which reads as a different tag from the one typed anywhere else.
  return leaf.normalizeTag(name.normalize('NFC'));
}

/** Labels that say something about the note. Books are its `@REF`; a name has to be in the reader's words. */
function meaningfulLabels(leaf: InterleafEngine, labels: LeafLabel[], prose: string): LeafLabel[] {
  const words = ` ${prose.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return labels.filter(({ name, auto, category }) => {
    if (!name.trim()) return false;
    if (!auto) return true;
    if (category === 'book' || BOOK_NAMES.has(name.toLowerCase()) || leaf.parseRef(name)) return false;
    if (!category || !ENTITY_CATEGORIES.has(category)) return true;
    return words.includes(` ${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `);
  });
}

/**
 * A name Interleaf accepts: letters with their marks, digits and a little punctuation. Anything else
 * in an actor voids the whole file, and `serialize` writes it without complaint.
 */
function actorName(leaf: InterleafEngine, name: string): string | null {
  const without = (rejected: RegExp): string =>
    name
      .normalize('NFC')
      .replace(rejected, '')
      // A mark with no letter under it, which the line above can leave behind.
      .replace(/(?<![\p{L}\p{N}\p{M}])\p{M}+/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  const clean = without(/[^\p{Alphabetic}\p{M}\p{N}\s.,&'’_-]/gu);
  if (!/[\p{L}\p{N}]/u.test(clean)) return null;
  // Its list of marks leaves out a few rare ones, and losing a mark beats losing the file.
  const accepted = leaf.parse(`by human:"${clean}"\n`).diagnostics.length === 0;
  return accepted ? clean : without(/[^\p{Alphabetic}\p{N}\s.,&'’_-]/gu);
}

const HARVOUS_ACTOR = 'source:harvous';

// ─── Document ────────────────────────────────────────────────────────────────

/** Color for color; `neutral` is a highlight with none, which is what an underline is. */
const ACCENT_TO_MARK: Record<StudyHighlightAccentKey, MarkStyle> = {
  warmAmber: 'gold',
  skyBlue: 'blue',
  violet: 'purple',
  mintGreen: 'green',
  coralRose: 'pink',
  neutral: 'underline',
};

/** `Omit` that keeps a union a union. */
type Draft<T> = T extends unknown ? Omit<T, 'id' | 'line' | 'endLine' | 'blame'> : never;

/** One note per source: the newest copy, plus any older one the reader went on to change. */
function dropOlderCopies(notes: LeafNoteInput[], annotated: Set<string>): { kept: LeafNoteInput[]; dropped: number } {
  const newest = new Map<string, LeafNoteInput>();
  for (const note of notes) {
    if (!note.copiedFrom || note.locked) continue;
    const seen = newest.get(note.copiedFrom);
    if (!seen || note.createdAt > seen.createdAt) newest.set(note.copiedFrom, note);
  }
  const kept = notes.filter(
    (note) =>
      !note.copiedFrom ||
      note.locked ||
      newest.get(note.copiedFrom) === note ||
      note.editedSinceCreated ||
      annotated.has(note.id),
  );
  return { kept, dropped: notes.length - kept.length };
}

export async function buildLeafDocument(
  leaf: InterleafEngine,
  input: LeafDocumentInput,
  loadBibleText: LoadBibleText,
): Promise<{ content: string; summary: LeafSummary }> {
  const summary: LeafSummary = {
    notes: 0,
    highlights: 0,
    leftOut: { noVerse: 0, locked: 0, verseOnly: 0, highlights: 0, duplicates: 0, tags: 0 },
  };
  const reader = `human:${actorName(leaf, input.author) ?? 'me'}`;
  const artifacts: Artifact[] = [];
  const add = (artifact: Draft<Artifact>, date: string | null, by = reader) => {
    const [actorKind, ...id] = by.split(':');
    const blame: Blame = {
      by,
      actorKind: actorKind as Blame['actorKind'],
      actorId: id.join(':'),
      // Reading dates share one line, and where they were logged is not worth a stamp on it.
      via: by === HARVOUS_ACTOR || artifact.kind === 'read' ? null : HARVOUS_ACTOR,
      status: 'verified',
      verifiedBy: null,
      verifiedDate: null,
      date,
    };
    artifacts.push({ ...artifact, id: `${artifact.kind}:${artifacts.length}`, line: 0, endLine: 0, blame } as Artifact);
  };
  const seenNotes = new Set<string>();
  const addNote = (ref: string, text: string, tags: string[], date: string | null, by = reader): boolean => {
    const key = `${ref}|${by}|${lettersOf(text) || text}`;
    if (seenNotes.has(key)) return false;
    seenNotes.add(key);
    add({ kind: 'note', ref, text, tags, inlineRefs: [] }, date, by);
    return true;
  };

  // Highlights, and what was written on them.
  const lockedIds = new Set(input.notes.filter((note) => note.locked).map((note) => note.id));
  const annotationsByNote = new Map<string, Array<{ about: string; text: string }>>();
  const seenMarks = new Set<string>();
  for (const highlight of input.highlights) {
    const annotation = own(highlight.annotation).trim();
    const inLockedNote = highlight.parentNoteId !== null && lockedIds.has(highlight.parentNoteId);

    if (highlight.kind === 'scriptureLink') {
      const passages = inLockedNote ? [] : parsePassages(leaf, highlight.scriptureReference ?? '');
      if (passages.length === 0) {
        summary.leftOut.highlights++;
        continue;
      }
      const style = ACCENT_TO_MARK[isStudyHighlightAccentKey(highlight.accent) ? highlight.accent : 'warmAmber'];
      const quote = highlight.phrase?.replace(/\s+/g, ' ').trim() || null;
      const translation = highlight.translation?.trim().toUpperCase() ?? '';
      // Only words belong to a translation. A whole verse is the same verse in all of them.
      const tr = quote && /^[A-Z0-9_-]{2,12}$/.test(translation) ? translation : null;
      // Words picked out of a split passage could sit in either half, so they get the whole span.
      const last = passages[passages.length - 1];
      const span = quote && last !== passages[0] ? leaf.buildVerseRange(passages[0].ref, last.ref).canonical : null;
      const refs = span ? [span] : passages.map((passage) => passage.ref);
      for (const ref of refs) {
        // The same verse highlighted in the reader and in a note's scripture card is one highlight.
        const key = [ref, style, quote, tr].join('|');
        if (seenMarks.has(key)) continue;
        seenMarks.add(key);
        add({ kind: 'mark', ref, style, quote, tr, tags: [] }, highlight.date);
      }
      const prose = new Prose(leaf, refs[0]);
      const text = prose.render(prose.linkText(toLeafProse(annotation)));
      if (text) addNote(refs[0], text, [], highlight.date);
      summary.highlights++;
    } else if (highlight.kind === 'miniNote' && highlight.parentNoteId && annotation && !inLockedNote) {
      // The color on a note's own words has nowhere to go, but what was written about them does.
      const about = own(highlight.anchorText).replace(/\s+/g, ' ').trim();
      if (!annotationsByNote.has(highlight.parentNoteId)) annotationsByNote.set(highlight.parentNoteId, []);
      annotationsByNote.get(highlight.parentNoteId)!.push({ about, text: annotation });
    }
  }

  // Notes. Oldest first, so of two identical ones the original is the one kept.
  const { kept, dropped } = dropOlderCopies(input.notes, new Set(annotationsByNote.keys()));
  summary.leftOut.duplicates += dropped;
  const placed: Array<{ note: LeafNoteInput; passage: LeafPassage }> = [];
  for (const note of [...kept].sort((a, b) => a.createdAt - b.createdAt)) {
    if (note.locked) {
      summary.leftOut.locked++;
      continue;
    }
    const passage = findNotePassage(leaf, note);
    if (passage) placed.push({ note, passage });
    else if (note.title?.trim() || htmlToPlainText(note.html) || annotationsByNote.has(note.id)) summary.leftOut.noVerse++;
  }
  const bibleText = await loadBibleText([...new Map(placed.map(({ passage }) => [passage.ref, passage])).values()]);

  const lostTags = new Set<string>();
  for (const { note, passage } of placed) {
    const prose = new Prose(leaf, passage.ref);
    const translations = [
      ...(bibleText.get(passage.ref) ?? []),
      ...(note.scripture ? [[htmlToPlainText(note.scripture.originalText)]] : []),
    ];
    const heading = headingFrom(leaf, note.title, passage.ref);
    tokenFor.current = prose;
    const body = toLeafProse(note.html.trim() ? turndown.turndown(own(note.html)) : '')
      .split('\n\n')
      .filter((block) => !isVersePaste(block, translations))
      .filter((block) => !(heading && /^\*\*[^\n]*\*\*$/.test(block) && lettersOf(block) === lettersOf(heading)))
      .join('\n\n');
    const annotations = (annotationsByNote.get(note.id) ?? [])
      .map(({ about, text }) => `- ${about ? `On “${about}”: ` : ''}${toLeafProse(text).replace(/\s*\n\s*(?:- )?/g, ' ')}`)
      .join('\n');

    const by =
      note.writtenBy && 'harvous' in note.writtenBy
        ? HARVOUS_ACTOR
        : note.writtenBy
          ? `human:${actorName(leaf, note.writtenBy.name) ?? 'unknown'}`
          : reader;
    const linkedBody = prose.linkText(body);
    const linkedHeading = heading ? prose.linkText(`**${heading}**`) : '';
    // What the reader wrote on someone else's note is still the reader's.
    const parts = by === reader ? [linkedHeading, linkedBody, prose.linkText(annotations)] : [linkedHeading, linkedBody];
    const linked = parts.filter(Boolean).join('\n\n');

    let written = false;
    let repeated = false;
    if (hasWords(linked)) {
      const text = prose.render(linked).replace(/\n{3,}/g, '\n\n').trim();
      const tags = new Set<string>();
      for (const label of meaningfulLabels(leaf, note.labels, linked)) {
        const tag = leafTag(leaf, label.name);
        if (tag) tags.add(tag);
        else lostTags.add(label.name);
      }
      written = addNote(passage.ref, text, [...tags], note.date, by);
      repeated = !written;
    } else {
      // Nothing but passages: that is a cross-reference, not an empty note.
      for (const to of prose.targets(linked)) {
        add({ kind: 'xref', from: passage.ref, to, bidirectional: false, rel: 'see' }, note.date, by);
        written = true;
      }
    }
    if (by !== reader && annotations) {
      written = addNote(passage.ref, prose.render(prose.linkText(annotations)), [], note.date) || written;
    }
    if (written) summary.notes++;
    else if (repeated) summary.leftOut.duplicates++;
    // The ones Harvous made are bookkeeping behind a pill; nobody would miss them.
    else if (!note.addedByHarvous) summary.leftOut.verseOnly++;
  }
  tokenFor.current = null;
  summary.leftOut.tags = lostTags.size;

  // Reading. One entry a day: switching translation mid-chapter is not reading it twice.
  const seenReads = new Set<string>();
  for (const reading of input.readings) {
    const [passage] = parsePassages(leaf, `${reading.book} ${reading.chapter}`);
    if (!passage || seenReads.has(`${passage.ref}|${reading.date}`)) continue;
    seenReads.add(`${passage.ref}|${reading.date}`);
    add({ kind: 'read', ref: passage.ref, date: reading.date, plan: null, tr: null }, reading.date);
  }

  const content = leaf.order(
    leaf.serialize({
      header: { title: input.title, v11n: 'eng', by: reader, date: input.date },
      artifacts,
      chains: [],
      rules: [],
      drafts: [],
      diagnostics: [],
    }),
    'canonical',
  );
  const { diagnostics } = leaf.parse(content);
  if (diagnostics.length > 0) {
    // Codes only: the messages quote the reader's notes.
    throw new Error(`The .leaf file did not validate (${[...new Set(diagnostics.map((d) => d.code))].join(', ')})`);
  }
  return { content, summary };
}
