import { describe, expect, it } from 'vitest';
import { foldPlanRows, PLAN_ARRIVAL_WINDOW_MS, type FeedPlan } from '../church-feed-plans';

const t0 = new Date('2026-12-10T18:00:00Z');
const at = (ms: number) => new Date(t0.getTime() + ms);

const advent: FeedPlan = {
  threadId: 'thread_advent',
  title: 'Advent: Hope, Peace, Joy, Love',
  stepNoteIds: ['n1', 'n2', 'n3', 'n4', 'n5'],
  createdAt: t0,
};

function plansFor(plan: FeedPlan, spaceId: string) {
  return new Map(plan.stepNoteIds.map((id) => [`${spaceId}:${id}`, plan]));
}

describe('foldPlanRows', () => {
  it('folds the steps that arrived with a plan into one entry at the newest step', () => {
    const rows = [
      { noteId: 'other', spaceId: 'adults', addedAt: at(60 * 60_000) },
      { noteId: 'n3', spaceId: 'adults', addedAt: at(2_000) },
      { noteId: 'n2', spaceId: 'adults', addedAt: at(1_000) },
      { noteId: 'n1', spaceId: 'adults', addedAt: at(0) },
      { noteId: 'older', spaceId: 'adults', addedAt: at(-60_000) },
    ];
    const folded = foldPlanRows(rows, plansFor(advent, 'adults'));
    expect(folded.map((e) => e.kind)).toEqual(['note', 'plan', 'note']);
    const plan = folded[1];
    if (plan.kind !== 'plan') throw new Error('expected a plan');
    expect(plan.rows.map((r) => r.noteId)).toEqual(['n3', 'n2', 'n1']);
    // Opens the plan's first step, not the newest row.
    expect(plan.firstNoteId).toBe('n1');
  });

  it('keeps a step added well after the plan as its own row', () => {
    const rows = [
      { noteId: 'n5', spaceId: 'adults', addedAt: at(PLAN_ARRIVAL_WINDOW_MS + 60_000) },
      { noteId: 'n1', spaceId: 'adults', addedAt: at(0) },
    ];
    const folded = foldPlanRows(rows, plansFor(advent, 'adults'));
    expect(folded.map((e) => e.kind)).toEqual(['note', 'plan']);
  });

  it('never folds a note into a plan from another channel', () => {
    const rows = [{ noteId: 'n1', spaceId: 'youth', addedAt: at(0) }];
    expect(foldPlanRows(rows, plansFor(advent, 'adults')).map((e) => e.kind)).toEqual(['note']);
  });

  it('keeps one plan per channel when the same plan lives in two', () => {
    const youthCopy: FeedPlan = { ...advent, threadId: 'thread_advent_youth', stepNoteIds: ['y1', 'y2'] };
    const plans = new Map([...plansFor(advent, 'adults'), ...plansFor(youthCopy, 'youth')]);
    const rows = [
      { noteId: 'y2', spaceId: 'youth', addedAt: at(1_000) },
      { noteId: 'n2', spaceId: 'adults', addedAt: at(1_000) },
      { noteId: 'y1', spaceId: 'youth', addedAt: at(0) },
      { noteId: 'n1', spaceId: 'adults', addedAt: at(0) },
    ];
    expect(foldPlanRows(rows, plans).map((e) => e.kind)).toEqual(['plan', 'plan']);
  });

  it('leaves a one-step plan as a note', () => {
    const single: FeedPlan = { ...advent, stepNoteIds: ['n1'] };
    const rows = [{ noteId: 'n1', spaceId: 'adults', addedAt: at(0) }];
    expect(foldPlanRows(rows, plansFor(single, 'adults')).map((e) => e.kind)).toEqual(['note']);
  });
});
