/** What the facing page follows: the passage nearest the line you are on, and where that line is. */
import { passageStart } from './open-notebook';

export type Passage = { reference: string; book: string; chapter: number; from: number; to: number };

/** "Romans 8:15-17" is verses 15 to 17. A whole chapter opens at its first three. */
export function readPassage(reference: string | null | undefined): Passage | null {
  const start = passageStart(reference);
  if (!start || !reference) return null;
  const verses = /:(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(reference);
  const from = verses ? Number(verses[1]) : 1;
  const to = verses ? Math.max(from, Number(verses[2] ?? verses[1])) : 3;
  return { reference, book: start.book, chapter: start.chapter, from, to };
}

const PILL = '[data-scripture-reference]';
const referenceOf = (pill: Element | undefined | null) => pill?.getAttribute('data-scripture-reference') ?? null;

/**
 * The line the caret is in, and the passage it goes with: one in the line itself (the last before the
 * caret's end), otherwise the nearest one above it, otherwise the first on the page.
 */
export function passageAt(page: HTMLElement, at: Node | null): { line: HTMLElement | null; reference: string | null } {
  let line: HTMLElement | null = at instanceof HTMLElement ? at : at?.parentElement ?? null;
  while (line && line.parentElement !== page && line !== page) line = line.parentElement;
  if (line === page || !line || !page.contains(line)) line = null;
  const pills = [...page.querySelectorAll(PILL)];
  if (!line) return { line: (pills[0]?.closest('p, li, h2, h3, blockquote') as HTMLElement | null) ?? null, reference: referenceOf(pills[0]) };
  const inside = [...line.querySelectorAll(PILL)];
  if (inside.length) return { line, reference: referenceOf(inside[inside.length - 1]) };
  const above = pills.filter((pill) => line!.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_PRECEDING);
  return { line, reference: referenceOf(above[above.length - 1] ?? pills[0]) };
}

/** From the end of your line, across the fold, to the top of the facing page. */
export function threadPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const reach = Math.max(24, (to.x - from.x) * 0.55);
  return `M${from.x} ${from.y} C${from.x + reach} ${from.y} ${to.x - reach} ${to.y} ${to.x} ${to.y}`;
}
