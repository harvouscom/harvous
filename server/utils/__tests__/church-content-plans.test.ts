/**
 * A study plan sent for review or scheduled (Derek, Dec 10 2026, canvas "How a published study
 * plan reaches the congregation": A) rides the note submission machinery. These pin the joins
 * where a plan row must not be treated as a note.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planSubmission } from '../church-content';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('plan submissions', () => {
  it('follow the note rule: approval wins over a time, and the time rides along', () => {
    const at = new Date('2026-12-20T14:00:00Z');
    expect(planSubmission({ approvalRequired: false, publishAt: null })).toBe('publish_now');
    expect(planSubmission({ approvalRequired: false, publishAt: at })).toBe('scheduled');
    expect(planSubmission({ approvalRequired: true, publishAt: null })).toBe('in_review');
    expect(planSubmission({ approvalRequired: true, publishAt: at })).toBe('in_review');
  });

  it('go live as a plan copy, not by adding the first step to the channel', () => {
    const content = source('server/utils/church-content.ts');
    const claim = content.indexOf('if (row.planThreadId) return row;');
    const addNote = content.indexOf('await associateAuthoredNoteWithSpace(tx, {');
    expect(claim).toBeGreaterThan(-1);
    expect(claim).toBeLessThan(addNote);
    expect(content).toContain('if (claimed.planThreadId) return publishClaimedPlan(claimed, now);');
  });

  it('mark the row failed, with the reason, when the copy is refused or throws', () => {
    const content = source('server/utils/church-content.ts');
    const fn = content.slice(content.indexOf('async function publishClaimedPlan'));
    expect(fn).toContain("status: 'failed'");
    expect(fn).toContain("eq(ChurchContentSubmissions.status, 'published')");
    expect(fn).toContain("notifyAuthorOfOutcome({ submissionId: row.id, outcome: 'failed', now })");
  });

  it('stay out of the note menu, and a note submit cannot take over a waiting plan', () => {
    const routes = source('server/routes/church-content.ts');
    expect(routes).toContain('isNull(ChurchContentSubmissions.planThreadId)');
    expect(routes.match(/return c\.json\(PLAN_HOLDS_NOTE, 409\)/g)?.length).toBe(2);
  });

  it('read as the plan in the Content list, the review pane and the author notice', () => {
    expect(source('server/routes/church-content.ts')).toContain('.leftJoin(Threads, eq(Threads.id, ChurchContentSubmissions.planThreadId))');
    expect(source('server/routes/church-content.ts')).toContain('planPreview(loaded.submission.planThreadId');
    expect(source('server/utils/church-content-push.ts')).toContain('coalesce(${Threads.title}, ${Notes.title})');
  });
});
