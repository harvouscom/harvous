/**
 * A class with a lesson a week: which lesson is this week's, and what each one
 * says about its day.
 *
 * Pure, and on the client, because "this week" is a question about the viewer's
 * own calendar — the same reason `currentSermonFor` lives beside it.
 */
import { localTodayIso } from './church-services';
import { parseLocalDateInput } from './proto-date-picker';

/** Lesson date ('YYYY-MM-DD') by step note id. Empty for a plan with no dates. */
export type LessonDates = Record<string, string>;

/**
 * The next lesson, today included; once the class has met for the last time, the
 * last one. Null when nothing is dated, and the leader's own marker decides.
 */
export function currentLessonId(
  orderedNoteIds: readonly string[],
  dates: LessonDates,
  todayIso: string = localTodayIso(),
): string | null {
  let next: string | null = null;
  let last: string | null = null;
  for (const id of orderedNoteIds) {
    const date = dates[id];
    if (!date) continue;
    if (date >= todayIso && (next === null || date < dates[next])) next = id;
    if (last === null || date > dates[last]) last = id;
  }
  return next ?? last;
}

/** A lesson whose day has passed and that the viewer never opened. */
export function isMissedLesson(
  date: string | undefined,
  opened: boolean,
  todayIso: string = localTodayIso(),
): boolean {
  return Boolean(date) && date! < todayIso && !opened;
}

/** "Sun, Jan 17" */
export function lessonDateLabel(date: string): string {
  const parsed = parseLocalDateInput(date);
  return parsed
    ? parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    : date;
}
