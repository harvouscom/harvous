/**
 * "From your church" folds a freshly published study plan into one item.
 *
 * Publishing a plan into a channel (`study-plan-publish.ts`, or a planner series published as a
 * plan) writes every step to the channel at once. The feed reads `SpaceNotes`, so before this
 * each step arrived as its own row, and Home, which shows three, showed three unrelated-looking
 * steps of a five-step plan and pushed everything else off (church audit, Dec 10 2026, item 1).
 *
 * The rule (Derek, Dec 10 2026, canvas "How a published study plan reaches the congregation": A):
 *
 *   - **A plan's steps that arrived with the plan are one item.** "With the plan" means the step
 *     reached the channel within `PLAN_ARRIVAL_WINDOW_MS` of the plan's Thread being created,
 *     which is how every publish path writes them: Thread and steps in one go.
 *   - **A step added later is news of its own** and stays a note row, so a leader adding Week 5
 *     in January still tells people about Week 5.
 *   - The item stands where the plan's newest step stood, is new if any folded step is new, and
 *     opens the plan's first live step in the channel, where the plan's trail shows the rest.
 *
 * `foldPlanRows` is pure so the rule can be tested without a database; the route supplies what
 * it looked up.
 */
import { db, NoteThreads, SpaceNotes, Threads, and, eq, inArray, isNull } from '../db';
import { parseSequenceNoteIds } from './thread-sequence';

/** Publish writes the Thread and its steps in one request; ten minutes is generous for that. */
export const PLAN_ARRIVAL_WINDOW_MS = 10 * 60_000;

export type FeedPlan = {
  threadId: string;
  title: string;
  /** Steps live in the channel now, in plan order. */
  stepNoteIds: string[];
  createdAt: Date | string | null;
};

export type FoldableRow = {
  noteId: string;
  spaceId: string;
  addedAt: Date | string | null;
};

export type FoldedEntry<R> =
  | { kind: 'note'; row: R }
  | { kind: 'plan'; plan: FeedPlan; rows: R[]; firstNoteId: string };

function time(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Folds rows (newest first) into notes and plans, keeping the order of each entry's newest row.
 *
 * `planByNoteKey` maps `${spaceId}:${noteId}` to the sequence Thread in that same channel the note
 * is a step of. A note that is a step of a plan in another space never folds here.
 */
export function foldPlanRows<R extends FoldableRow>(
  rows: R[],
  planByNoteKey: Map<string, FeedPlan>,
): FoldedEntry<R>[] {
  const out: FoldedEntry<R>[] = [];
  const planEntry = new Map<string, Extract<FoldedEntry<R>, { kind: 'plan' }>>();

  for (const row of rows) {
    const plan = planByNoteKey.get(`${row.spaceId}:${row.noteId}`);
    const created = time(plan?.createdAt);
    const added = time(row.addedAt);
    const arrivedWithPlan =
      plan && plan.stepNoteIds.length > 1 && created !== null && added !== null
        ? Math.abs(added - created) <= PLAN_ARRIVAL_WINDOW_MS
        : false;
    if (!plan || !arrivedWithPlan) {
      out.push({ kind: 'note', row });
      continue;
    }
    const key = `${row.spaceId}:${plan.threadId}`;
    const existing = planEntry.get(key);
    if (existing) {
      existing.rows.push(row);
      continue;
    }
    const entry = { kind: 'plan' as const, plan, rows: [row], firstNoteId: plan.stepNoteIds[0] ?? row.noteId };
    planEntry.set(key, entry);
    out.push(entry);
  }
  return out;
}

/**
 * The sequence Threads, in the same channel, that these feed rows are steps of. One query for the
 * memberships, one for the steps still live in those channels.
 */
export async function loadFeedPlans(rows: FoldableRow[]): Promise<Map<string, FeedPlan>> {
  const byKey = new Map<string, FeedPlan>();
  if (rows.length === 0) return byKey;

  const noteIds = [...new Set(rows.map((row) => row.noteId))];
  const memberships = await db
    .select({
      noteId: NoteThreads.noteId,
      threadId: Threads.id,
      title: Threads.title,
      spaceId: Threads.spaceId,
      sequenceNoteIds: Threads.sequenceNoteIds,
      createdAt: Threads.createdAt,
    })
    .from(NoteThreads)
    .innerJoin(Threads, eq(Threads.id, NoteThreads.threadId))
    .where(and(inArray(NoteThreads.noteId, noteIds), eq(Threads.mode, 'sequence')));
  if (memberships.length === 0) return byKey;

  const rowSpaces = new Set(rows.map((row) => `${row.spaceId}:${row.noteId}`));
  const relevant = memberships.filter(
    (m) => m.spaceId !== null && rowSpaces.has(`${m.spaceId}:${m.noteId}`),
  );
  if (relevant.length === 0) return byKey;

  // Live steps per plan: members of the Thread that are still in its channel.
  const threadIds = [...new Set(relevant.map((m) => m.threadId))];
  const live = await db
    .select({ threadId: NoteThreads.threadId, noteId: NoteThreads.noteId, spaceId: SpaceNotes.spaceId })
    .from(NoteThreads)
    .innerJoin(SpaceNotes, eq(SpaceNotes.noteId, NoteThreads.noteId))
    .where(and(inArray(NoteThreads.threadId, threadIds), isNull(SpaceNotes.removedAt)));

  const plans = new Map<string, FeedPlan>();
  for (const m of relevant) {
    if (plans.has(m.threadId)) continue;
    const liveIds = new Set(
      live.filter((l) => l.threadId === m.threadId && l.spaceId === m.spaceId).map((l) => l.noteId),
    );
    const ordered = parseSequenceNoteIds(m.sequenceNoteIds).filter((id) => liveIds.has(id));
    // Steps the stored order doesn't name yet still count, after the named ones.
    for (const id of liveIds) if (!ordered.includes(id)) ordered.push(id);
    plans.set(m.threadId, { threadId: m.threadId, title: m.title, stepNoteIds: ordered, createdAt: m.createdAt });
  }
  for (const m of relevant) {
    byKey.set(`${m.spaceId}:${m.noteId}`, plans.get(m.threadId)!);
  }
  return byKey;
}
