/** What a group has written for one gathering, and whether you have written yours. */
import type { SpaceNoteRow } from '../../hooks/queries/useSpace';
import { parseLocalDateInput } from '../../lib/proto-date-picker';
import type { Gathering } from './open-notebook';

const DAY = 86_400_000;

/**
 * The pages for a gathering are the ones started after the last one and up to a day after this one. The
 * server never says which gathering a note was written for, so this goes by the dates everyone can see.
 */
export function pagesForGathering(notes: SpaceNoteRow[], gathering: Gathering | null, all: Gathering[]): SpaceNoteRow[] {
  const day = gathering ? parseLocalDateInput(gathering.serviceDate)?.getTime() : undefined;
  if (!gathering || day === undefined) return [];
  const before = all
    .map((other) => parseLocalDateInput(other.serviceDate)?.getTime() ?? NaN)
    .filter((time) => time < day);
  const from = before.length ? Math.max(...before) + DAY : day - 7 * DAY;
  return notes.filter((note) => {
    const at = note.createdAt ? new Date(note.createdAt).getTime() : NaN;
    return at >= from && at < day + 2 * DAY;
  });
}

export function namesLine(names: string[]): string {
  const one = [...new Set(names.map((name) => name.trim().split(/\s+/)[0] || 'Someone'))];
  if (one.length === 1) return `${one[0]} has written`;
  if (one.length === 2) return `${one[0]} and ${one[1]} have written`;
  return `${one[0]}, ${one[1]} and ${one.length - 2} more have written`;
}
