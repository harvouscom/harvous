/**
 * Which server version an editor's text descends from — its *base*.
 *
 * A save carries `expectedVersion` so the server can refuse one built on a body that has since
 * moved on. That only works if the number describes the text being sent. It used to be read
 * from the query cache at send time, and the cache is refreshed by every refetch (opening the
 * tab, focusing it) whether or not the editor took the refetched body. A second tab holding an
 * old body therefore sent *old text with the newest number*, and the server had no reason to
 * refuse it: the newer text was overwritten, sometimes with nobody typing.
 *
 * So the editor tracks its own base, and only these things move it: taking a server body, this
 * tab's own saves landing, or a newer version that turns out to say the same thing.
 */

import {
  noteHtmlEquivalentIgnoringScripturePills,
  notePlainTextEquivalent,
} from './note-draft-staleness';

/**
 * Version steps this page itself produced: `from -> to`, per note.
 *
 * Several writers in one tab can queue behind each other (autosave, folder, template), and a
 * step taken by one is not a foreign change to the next. Following these steps keeps an honest
 * base from reading as a conflict with ourselves.
 */
const ownSteps = new Map<string, Map<number, number>>();
const MAX_STEPS_PER_NOTE = 50;

export function recordOwnNoteVersionStep(noteId: string, from: unknown, to: unknown): void {
  if (!noteId || typeof from !== 'number' || typeof to !== 'number' || to <= from) return;
  let steps = ownSteps.get(noteId);
  if (!steps) {
    steps = new Map();
    ownSteps.set(noteId, steps);
  }
  steps.set(from, to);
  if (steps.size > MAX_STEPS_PER_NOTE) steps.delete(steps.keys().next().value as number);
}

/** The newest version reachable from `base` through this page's own saves alone. */
export function followOwnNoteVersionSteps(noteId: string, base: number): number {
  const steps = ownSteps.get(noteId);
  let version = base;
  for (let next = steps?.get(version); next !== undefined; next = steps?.get(version)) {
    version = next;
  }
  return version;
}

/**
 * An `expectedVersion` no stored note can have. Sent when the text is known to descend from
 * some older body but not which one, so the server answers with an ordinary conflict.
 */
export const UNKNOWN_STALE_NOTE_VERSION = 0;

const IMG_SRC_RE = /<img\b[^>]*\bsrc\s*=\s*["']([^"']*)["']/gi;

function imageSources(html: string | null | undefined): string {
  return Array.from((html ?? '').matchAll(IMG_SRC_RE), (m) => m[1]).join('\n');
}

/**
 * Whether two bodies hold the same words and pictures.
 *
 * Markup is ignored because the server rewrites it around text the editor sent (scripture
 * pills, quote blocks); treating that as someone else's edit is what used to produce phantom
 * "changed somewhere else" conflicts. Letter case is ignored for the same reason: the server
 * capitalizes the first letter of what it stores.
 */
export function sameNoteBody(a: string | null | undefined, b: string | null | undefined): boolean {
  if (noteHtmlEquivalentIgnoringScripturePills(a, b)) return true;
  return (
    notePlainTextEquivalent((a ?? '').toLowerCase(), (b ?? '').toLowerCase()) &&
    imageSources(a) === imageSources(b)
  );
}

/** A blank title matches anything: the server fills one in when the editor sends none. */
function sameNoteTitle(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  return !left || !right || left === right;
}

export interface NoteText {
  title: string;
  content: string;
}

export type ServerBodyDecision =
  /** Nothing foreign here — the editor's text already accounts for this version. */
  | 'advance'
  /** Someone else's text, and nothing unsaved in this editor: show the newer body. */
  | 'adopt'
  /** Someone else's text while this editor holds unsaved work: keep the old base, so the save conflicts. */
  | 'hold';

/** What an open editor should do with a server body it did not ask for. */
export function decideServerBody(input: {
  incoming: NoteText & { version: number };
  /** Undefined until a version is known for what the editor was seeded with. */
  baseVersion: number | undefined;
  live: NoteText;
  /** Bodies this editor is known to have been given or to have sent. */
  known: (NoteText | null | undefined)[];
  /** The editor holds text the server has not confirmed. */
  hasUnsavedText: boolean;
}): ServerBodyDecision {
  const { incoming, baseVersion, live, known, hasUnsavedText } = input;
  if (baseVersion !== undefined && incoming.version <= baseVersion) return 'advance';
  const matches = (body: NoteText | null | undefined) =>
    !!body && sameNoteTitle(body.title, incoming.title) && sameNoteBody(body.content, incoming.content);
  if (matches(live)) return 'advance';
  if (!hasUnsavedText) return 'adopt';
  return known.some(matches) ? 'advance' : 'hold';
}
