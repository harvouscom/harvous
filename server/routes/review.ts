/**
 * Review — the reader's own study, handed back to them on a schedule they can predict.
 *
 * Every route here is gated on the `review` feature key. The gate is per-route rather than
 * per-router because `requireFeature` needs an authenticated context, and mounting it at the
 * router level would run it before `requireAuth` on the same request.
 *
 * Nothing in this file calls a model. The prompts are authored (src/utils/review-prompts.ts),
 * the schedule is arithmetic (src/utils/review-scheduling.ts), and what the reader writes is
 * stored and never graded. See docs/future/REVIEWS_CHALLENGES_SEASON_PASS_STRATEGY.md.
 */

import type { ReviewPromptKey } from '@/utils/review-prompts';
import { TRANSLATION_ORDER } from '@/data/translations';
import {
  DEFAULT_SAMPLE_EXERCISE,
  isSampleExercise,
  type SampleAnswer,
  type SampleExercise,
} from '@/utils/review-sample';
import { Hono, type Context } from 'hono';
import { getAuthenticatedAuth, requireAuth } from '../middleware/auth';
import { requireFeature } from '../middleware/require-feature';
import { requireReviewAccess, reviewScopeOf } from '../utils/review-access';
import { refillChurchReviewQueue } from '../utils/church-review-delivery';
import { rateLimit } from '@/utils/rate-limit';
import { handleAPIError } from '@/utils/error-handling';
import { isReviewTableMissing } from '../utils/pg-undefined-relation';
import {
  REVIEW_INBOX_MAX_ROWS,
  REVIEW_INBOX_UNASKABLE_SLACK,
  REVIEW_SESSION_CAP,
  isReviewItemKind,
  isReviewItemStatus,
  REVIEW_MAX_ATTEMPTS,
  isReviewOutcome,
  maxAttemptsFor,
  type ReviewOutcome,
} from '@/utils/review-item-kinds';
import { describeDislike } from '@/utils/review-exercise-feedback';
import { describeNextReturn } from '@/utils/review-scheduling';
import { REVIEW_REASK_OUTCOMES } from '@/utils/review-dock-state';
import { REVIEW_EXERCISE_FAMILIES } from '@/utils/review-exercise-families';
import {
  applyReviewOutcome,
  askedRungFor,
  chapterTruthFor,
  gradeAnswerFor,
  stepBackReviewItem,
  verseTruthFor,
  buildReviewItemSummaries,
  buildReviewItemViews,
  buildReviewReveal,
  createReviewItem,
  deferReviewItem,
  getReviewItem,
  composeTodaySittingFor,
  listHeldSince,
  listReviewItems,
  nextScheduledReviewAt,
  recordReviewEvent,
  itemsShownSince,
  reviewDislikeRowsFor,
  setReviewItemStatus,
  buildReviewSample,
  gradeReviewSample,
} from '../utils/review-service';
import { engineColdStartFor, refillReviewQueue } from '../utils/review-opportunities';
import { buildReviewSitting } from '../utils/review-sitting';

const route = new Hono();

/** The longest a free-text attempt may be. Generous for a paragraph, bounded against abuse. */
/** No verse this app shows runs past a couple of hundred words. */
const MAX_WORD_INDEX = 400;
/** `MAX_BLANK_SHARE` caps a cloze well below this; the bound is for what arrives, not what we build. */
const MAX_CLOZE_BLANKS = 24;
/** The same twelve the outcome route allows: no verse splits into more phrases than that. */
const MAX_ORDER_POSITIONS = 12;
const MAX_CLOZE_WORD_LENGTH = 40;
const MAX_ATTEMPT_LENGTH = 4000;

/**
 * How long after a real answer a second look is still part of the same sitting. A bound on a
 * free marking route rather than a definition of a sitting: past it the item is asked for real.
 */
const REVIEW_PRACTICE_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * The reader's own midnight, sent by the client as `?dayStart=<ISO>`.
 *
 * The client is the only end that knows it. There is no trustworthy per-user timezone here —
 * `UserMetadata.timezone` exists for reminders and is null for most accounts, and the study-feed
 * route refuses to guess one for exactly this reason. An instant is also better than a zone: no
 * IANA arithmetic on this end, and a reader who travels is simply in a different day the moment
 * their device says so.
 *
 * Clamped, because it decides how much of today's work is counted as done. Twenty-six hours
 * covers every real offset including the odd ones; anything outside it is a clock that is wrong
 * or a value that was tampered with, and both get the old behaviour — no day, no progress shown
 * — rather than a sitting that has been quietly emptied.
 */
const MAX_DAY_START_AGE_MS = 26 * 60 * 60 * 1000;

function readerDayStart(c: Context, now: Date): Date | null {
  const raw = c.req.query('dayStart');
  if (!raw) return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return null;
  if (at.getTime() > now.getTime()) return null;
  if (now.getTime() - at.getTime() > MAX_DAY_START_AGE_MS) return null;
  return at;
}

/**
 * The inbox — at most three rows, and never a count of what is not shown.
 *
 * `hasMore` is a boolean rather than a number on purpose. The strategy doc's named failure
 * mode is an escalating "27 due" badge, and the honest way to avoid it is not to send the
 * number to the client at all: a count that exists in the payload eventually gets rendered.
 */
route.get('/api/review/inbox', requireAuth, rateLimit('read'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const now = new Date();

    /*
     * Top up from the reader's own study, capped per rolling day. Lazy on purpose: no cron, no
     * guessed timezone, and nothing accumulates while they are away.
     *
     * Beside this read now, not in front of it — as the session read has done since it learned
     * the same lesson. Home waits for the inbox before it paints, and the engine is capped at a
     * handful a day, so nine opens in ten it was half a second of work that changed nothing.
     * What it adds is in the next read.
     */
    const scope = reviewScopeOf(c);
    // The engine tops up a reader's *own* study, which a church-only reader does not have here.
    if (scope.access === 'full') void refillReviewQueue(auth.userId, now).catch(() => {});
    /* Awaited, unlike the engine: a follower's first open would otherwise be empty until the next
       read. Bounded (a few indexed reads, once a minute per reader) and it never throws. */
    await refillChurchReviewQueue(auth.userId, now);

    /*
     * Fetch, then drop, then cut — in that order, and only then build. That order lives in
     * `composeTodaySittingFor` now, with the story of why cutting first broke production; the
     * session route composes through the same function so the two cannot drift.
     */
    const since = readerDayStart(c, now);
    const sitting = await composeTodaySittingFor(auth.userId, {
      since,
      cap: REVIEW_INBOX_MAX_ROWS,
      slack: REVIEW_INBOX_UNASKABLE_SLACK,
      now,
      scope,
    });
    const built = await buildReviewItemViews(auth.userId, sitting.rows, { dropUnaskable: true });
    const items = built.slice(0, REVIEW_INBOX_MAX_ROWS);
    const shownIds = new Set(items.map((item) => item.id));
    /*
     * How far through today's sitting the reader is.
     *
     * Not a backlog, and the distinction is the whole design: `goal` is what they have answered
     * plus what is actually on offer, capped at one sitting, so it cannot climb past eight
     * however much is waiting behind it. The named failure mode is an escalating "27 due", and a
     * number that never exceeds a single sitting is not that number. Measured from the built
     * rows rather than the composed ones, so a row dropped during the build does not leave a
     * goal the reader can never reach.
     */
    const today = since ? { answered: sitting.answered, goal: Math.min(REVIEW_INBOX_MAX_ROWS, sitting.answered + items.length) } : null;

    /*
     * Why there is nothing, when there is nothing.
     *
     * Only computed on an empty inbox, so the ordinary load pays nothing for it. An account can
     * sit behind the engine's cold start for days, and a Review section that renders nothing at
     * all in the meantime is indistinguishable from a Review section that is broken — which is
     * how it was reported, three times, by someone who could see the feature existed and had
     * never been shown a single item.
     */
    /*
     * Once the sitting is done, what it left the reader with: up to three things that are holding
     * now. Built only on a finished day, so the ordinary load pays nothing for it.
     */
    const holding =
      since && items.length === 0 && sitting.answered > 0
        ? await buildReviewItemViews(auth.userId, await listHeldSince(auth.userId, since))
        : [];

    const coldStart = items.length === 0 && scope.access === 'full' ? await engineColdStartFor(auth.userId, now) : null;

    return c.json({
      success: true,
      /* Which Review this is: everything (Plus), or a church's questions only. The client never
         derives it — a church-only reader has no Plus flag, and the section must still show. */
      access: scope.access,
      items,
      /* `built`, not `askable`: the build applies one drop rule the filter cannot, so the count
         that answers "is there more" has to be the built one. See the note above the cut. */
      hasMore: sitting.askableDue.some((row) => !shownIds.has(row.id)) || sitting.dueHitLimit,
      today,
      holding,
      coldStart: coldStart
        ? { ready: coldStart.ready, needed: coldStart.needed, opensAt: coldStart.opensAt?.toISOString() ?? null }
        : null,
    });
  } catch (error) {
    // A database without the tables yet is an empty inbox, not a broken Activity page.
    if (isReviewTableMissing(error)) {
      return c.json({ success: true, items: [], hasMore: false });
    }
    const standardError = handleAPIError(error, { endpoint: '/api/review/inbox', action: 'review_inbox' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * The manage list: everything, or one status. Used by the Review page, not the inbox.
 *
 * `view=summary` returns the same rows without building a question for any of them — see
 * `ReviewItemSummary`. Home asks for that on every load, because it reads this list for the
 * suggestion handoff and for two fold counts and renders none of it; the full build was
 * assembling eighteen questions to show at most two, on the critical path of the first paint.
 * The full shape is fetched when a reader actually opens a fold, which is a press that can carry
 * its own wait.
 *
 * Additive: no parameter means the old payload, so every existing consumer is untouched.
 */
route.get('/api/review/items', requireAuth, rateLimit('read'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const statusParam = c.req.query('status');
    if (statusParam && !isReviewItemStatus(statusParam)) {
      return c.json({ error: 'Unknown status', code: 'REVIEW_STATUS_INVALID' }, 400);
    }
    // Rejected rather than ignored, the same way an unknown status is: a typo that silently
    // returned the expensive shape would be a performance regression nobody could see.
    const viewParam = c.req.query('view');
    if (viewParam && viewParam !== 'summary') {
      return c.json({ error: 'Unknown view', code: 'REVIEW_VIEW_INVALID' }, 400);
    }
    const rows = await listReviewItems(
      auth.userId,
      statusParam && isReviewItemStatus(statusParam) ? statusParam : undefined,
      reviewScopeOf(c),
    );
    if (viewParam === 'summary') {
      const items = await buildReviewItemSummaries(auth.userId, rows, { dropUnaskable: true });
      return c.json({ success: true, items });
    }
    const items = await buildReviewItemViews(auth.userId, rows, { dropUnaskable: true });
    return c.json({ success: true, items });
  } catch (error) {
    if (isReviewTableMissing(error)) return c.json({ success: true, items: [] });
    const standardError = handleAPIError(error, { endpoint: '/api/review/items', action: 'review_items' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * One sitting's worth of due items.
 *
 * Capped rather than paginated: a session is a sitting, and "load more" on a review queue is
 * the backlog anxiety the doc rules out wearing a different hat. Whatever is left is still
 * there tomorrow, and tomorrow is when it should be asked about.
 */
route.get('/api/review/session', requireAuth, rateLimit('read'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const now = new Date();
    /*
     * The engine tops up beside this read, not in front of it.
     *
     * Refill was awaited first, which put half a second of engine work between the reader and a
     * sitting that, nine times in ten, it changed nothing about — it is capped at a handful a day
     * and most opens find the cap already spent. What it *does* add is not lost: the inbox read
     * still awaits it, Home loads before the dock opens, and anything it creates during this
     * read is in the next sitting. A sitting is a fixed set on purpose; one composed a beat before
     * the engine finished is the same thing it always was.
     */
    const scope = reviewScopeOf(c);
    if (scope.access === 'full') void refillReviewQueue(auth.userId, now).catch(() => {});
    await refillChurchReviewQueue(auth.userId, now);
    /*
     * Composed exactly as the inbox is, through the same function — including the day's budget,
     * which is what makes a sitting able to end. Without it the dock refilled from the same pool
     * that had just been answered, so eight questions became another eight, and the shelf's
     * count sat still while the reader worked.
     */
    const since = readerDayStart(c, now);
    const sitting = await composeTodaySittingFor(auth.userId, {
      since,
      cap: REVIEW_SESSION_CAP,
      slack: REVIEW_INBOX_UNASKABLE_SLACK,
      now,
      scope,
    });
    const rows = sitting.rows;
    /*
     * Every question with its exercise, built before the sitting leaves.
     *
     * The first question's exercise used to ride along and the page warmed the rest two at a
     * time — and a question whose builder came back empty was only discovered when the dock drew
     * its prompt over nothing. `buildReviewSitting` builds them all here, moves a question that
     * cannot be built to a rung that can, and leaves out any that cannot be built at all. The
     * page seeds each exercise into the cache the card reads, so a sitting asks for nothing more.
     */
    const { items, reveals } = await buildReviewSitting(auth.userId, rows, now);
    /*
     * Bookkeeping, so it happens beside the response rather than in front of it. Driven by
     * `items` rather than `rows`, and carrying the rung, because this log is the only denominator
     * a per-rung rate can have — and `rows` holds candidates the sitting then left out.
     */
    const rowById = new Map(rows.map((row) => [row.id, row]));
    /* Once a day per question: the dock re-reads its sitting, and a re-read is not a showing. */
    const shownSince = since ?? new Date(now.getTime() - 86_400_000);
    void itemsShownSince(auth.userId, items.map((item) => item.id), shownSince)
      .then((already) =>
        Promise.all(
          items.map((item) => {
            const row = rowById.get(item.id);
            return row && !already.has(item.id)
              ? recordReviewEvent(auth.userId, row, 'shown', { rungKey: item.promptKey })
              : Promise.resolve();
          }),
        ),
      )
      .catch(() => {});

    /* Kept one release for a page still reading the old field; `reveals` replaces it. */
    const first = items[0];
    const firstReveal = first ? reveals[first.id] ?? null : null;

    /*
     * With nothing due, when the next thing is scheduled — so the card can say why it is empty
     * rather than leaving the reader to wonder whether it broke. Only on the empty path: a
     * sitting with work in it pays nothing for a line it will not show.
     */
    const nextDueAt = items.length === 0 ? await nextScheduledReviewAt(auth.userId, now, scope) : null;

    return c.json({
      success: true,
      access: scope.access,
      items,
      reveals,
      ...(firstReveal ? { firstReveal } : {}),
      ...(nextDueAt ? { nextDueAt: nextDueAt.toISOString() } : {}),
    });
  } catch (error) {
    if (isReviewTableMissing(error)) return c.json({ success: true, items: [] });
    const standardError = handleAPIError(error, { endpoint: '/api/review/session', action: 'review_session' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * The reveal — deliberately its own request, made when the reader asks for it.
 *
 * Sending the note body with the prompt would put the answer in the page's memory while the
 * question is still on screen, which is a devtools tab away from being no exercise at all.
 * More to the point, the request itself is the signal: fetching this is what "I need to see
 * it" means, and the outcome recorded afterwards depends on whether it happened first.
 */
route.get('/api/review/items/:id/reveal', requireAuth, rateLimit('read'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const item = await getReviewItem(auth.userId, c.req.param('id') ?? '', reviewScopeOf(c));
    if (!item) return c.json({ error: 'Review item not found', code: 'REVIEW_ITEM_NOT_FOUND' }, 404);
    const reveal = await buildReviewReveal(auth.userId, item);
    return c.json({ success: true, ...reveal });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/items/:id/reveal', action: 'review_reveal' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.post('/api/review/items', requireAuth, rateLimit('write'), requireFeature('review'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const body = await c.req.json();
    const kind = typeof body?.kind === 'string' ? body.kind : '';
    if (!isReviewItemKind(kind)) {
      return c.json({ error: 'Unknown review kind', code: 'REVIEW_KIND_INVALID' }, 400);
    }

    const result = await createReviewItem(auth.userId, {
      kind,
      noteId: typeof body?.noteId === 'string' ? body.noteId : null,
      secondaryNoteId: typeof body?.secondaryNoteId === 'string' ? body.secondaryNoteId : null,
      studyThreadEntryId:
        typeof body?.studyThreadEntryId === 'string' ? body.studyThreadEntryId : null,
      scriptureReference:
        typeof body?.scriptureReference === 'string' ? body.scriptureReference : null,
      translation: typeof body?.translation === 'string' ? body.translation : null,
    });

    if ('error' in result) {
      return c.json({ error: result.error, code: 'REVIEW_ITEM_INVALID' }, 400);
    }

    const [view] = await buildReviewItemViews(auth.userId, [result.item]);
    return c.json({ success: true, item: view, created: result.created }, result.created ? 201 : 200);
  } catch (error) {
    if (isReviewTableMissing(error)) {
      return c.json({ error: 'Review is not available yet', code: 'REVIEW_UNAVAILABLE' }, 503);
    }
    const standardError = handleAPIError(error, { endpoint: '/api/review/items', action: 'review_item_create' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.post('/api/review/items/:id/outcome', requireAuth, rateLimit('write'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const item = await getReviewItem(auth.userId, c.req.param('id') ?? '', reviewScopeOf(c));
    if (!item) return c.json({ error: 'Review item not found', code: 'REVIEW_ITEM_NOT_FOUND' }, 404);
    // Marking, retries, practice and the schedule live in review-outcome.ts, shared with the child notebook.
    const reply = await reviewOutcomeReply(auth, item, await c.req.json());
    return c.json(reply.body, reply.status);
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/items/:id/outcome', action: 'review_outcome' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

type ReviewItemRow = NonNullable<Awaited<ReturnType<typeof getReviewItem>>>;
export type ReviewOutcomeReply = { status: 200 | 400 | 409; body: Record<string, unknown> };

/**
 * Marking, retries, practice, the schedule and the reply for one answer.
 *
 * Shared with the child notebook's Look back (server/routes/child-accounts.ts), which answers for
 * a child identity through its own session, so a child is marked and scheduled exactly like this
 * rather than by a copy. The caller resolves the item and who is answering.
 */
export async function reviewOutcomeReply(auth: { userId: string }, item: ReviewItemRow, body: any): Promise<ReviewOutcomeReply> {
  
  const outcome = typeof body?.outcome === 'string' ? body.outcome : '';
  if (!isReviewOutcome(outcome)) {
    return { status: 400, body: { error: 'Unknown outcome', code: 'REVIEW_OUTCOME_INVALID' } };
  }

  const attempt =
    typeof body?.attempt === 'string' ? body.attempt.slice(0, MAX_ATTEMPT_LENGTH) : null;

  /** Which go this is, 1-based. Bounded so a page cannot ask for unlimited tries. */
  const attemptNumber = Number.isInteger(body?.attemptNumber)
    ? Math.max(1, Math.min(REVIEW_MAX_ATTEMPTS, body.attemptNumber))
    : 1;

  /** A second look at something missed, which is marked and then changes nothing. */
  const practice = body?.practice === true;

  /*
   * Two rungs of the verse ladder have a right answer, and on those the reader's own verdict
   * is not the input — the arrangement or the option they chose is. Marked here rather than
   * in the page, because a puzzle whose answer key reached the client is not a puzzle.
   *
   * Every other rung stays exactly as it was: an open question, judged by the person who
   * wrote the note, with nothing stored to compare it against.
   */
  const answer =
    body?.answer && typeof body.answer === 'object'
      ? {
          order: Array.isArray(body.answer.order)
            ? body.answer.order.filter((v: unknown) => Number.isInteger(v)).slice(0, 12)
            : undefined,
          option: typeof body.answer.option === 'string' ? body.answer.option : undefined,
          // A church matching question: for each left row, the right index chosen. Validated
          // against the exercise's size by the grader.
          pairs: Array.isArray(body.answer.pairs)
            ? body.answer.pairs.filter((v: unknown) => Number.isInteger(v)).slice(0, 6)
            : undefined,
          // Which word the reader pointed at. Sanitised to an integer here rather than
          // trusted: it indexes a token array on the server.
          wordIndex: Number.isInteger(body.answer.wordIndex)
            ? Math.max(0, Math.min(MAX_WORD_INDEX, body.answer.wordIndex))
            : undefined,
          // The words filled into a cloze's gaps. Bounded on both axes: a verse never has
          // more blanks than this, and no single missing word is this long.
          // What the reader wrote back from the first letters. Bounded; graded, never stored
          // as the answer — `attempt` is the stored copy, and that is bounded separately.
          text: typeof body.answer.text === 'string' ? body.answer.text.slice(0, MAX_ATTEMPT_LENGTH) : undefined,
          words: Array.isArray(body.answer.words)
            ? body.answer.words
                .filter((w: unknown) => typeof w === 'string')
                .slice(0, MAX_CLOZE_BLANKS)
                .map((w: string) => w.slice(0, MAX_CLOZE_WORD_LENGTH))
            : undefined,
          // Which question the client believes it was shown. Only ever used to detect that
          // the material moved underneath it, never to decide the answer.
          promptKey: typeof body.answer.promptKey === 'string' ? body.answer.promptKey : undefined,
        }
      : null;
  /*
   * The rung the server resolved, which is also what decides how many goes it allows.
   *
   * Resolved on its own rather than by building the item's whole view for one string — see
   * `askedRungFor`. The full build cost more than a second of the answer's round trip and
   * every part of it but this was thrown away.
   */
  // Marked by kind inside the service, so a new kind can never fall into another's grader. The
  // two read the same memoised material, so side by side they share one load.
  const [askedKey, graded] = await Promise.all([
    askedRungFor(auth.userId, item),
    answer ? gradeAnswerFor(auth.userId, item, answer) : Promise.resolve(null),
  ]);
  const maxAttempts = maxAttemptsFor(askedKey);

  /*
   * A wrong first answer is not a verdict yet.
   *
   * Getting one wrong and being told "back in 4 days" teaches nothing — the whole point of
   * spaced repetition is that trying again *now*, and then seeing the right answer, is where
   * the learning happens. So a graded rung gets two goes or three — see `maxAttemptsFor` — and
   * how many it took is what decides
   * the interval:
   *
   *   right first time   → recalled  (a fortnight)
   *   right on the second → almost   (a few days)
   *   wrong twice         → revealed (tomorrow), with the answer shown
   *
   * Nothing is written on a non-final attempt: no outcome, no schedule, no event. The reader
   * is looking at the same question they were looking at a second ago.
   *
   * `attempt` comes from the page, which is the only thing that knows how many goes this has
   * had. A page that always claimed its first attempt would be giving itself a longer interval,
   * which is a way of asking to be shown a verse less often — not an exploit worth a round trip
   * to defend against.
   */
  if (graded && !graded.correct && attemptNumber < maxAttempts) {
    return { status: 200, body: {
      success: true,
      correct: false,
      finalized: false,
      attemptsLeft: maxAttempts - attemptNumber,
      attempts: { used: attemptNumber, total: maxAttempts },
      // What was right, so the next go can be about what was not. The parts index the
      // reader's own submission; nothing here names anything they did not write.
      ...(graded.parts ? { parts: graded.parts } : {}),
      ...(graded.reached ? { reached: graded.reached } : {}),
      /*
       * And one thing to go on, **only while there is a go left**.
       *
       * A retry that repeats the identical question with no new information is a second chance
       * to make the same mistake. This is the only branch a hint may appear in: the finalized
       * response below carries the answer itself, so a hint there would be a worse version of
       * something the reader is about to be shown anyway.
       *
       * It cannot buy the long interval — every second-or-later attempt already maps to
       * `almost` a few lines down, so the most a hinted answer earns is a few days.
       */
      ...(graded.hint ? { hint: graded.hint } : {}),
    } };
  }

  const verdict: ReviewOutcome | null = graded
    ? graded.correct
      ? attemptNumber > 1
        ? 'almost'
        : 'recalled'
      : 'revealed'
    : null;

  /*
   * One more look at something missed, which changes nothing about when it comes back.
   *
   * The sitting asks a missed item again before it ends — the strongest lever there is, and
   * the one the engine had none of: a miss left the queue and returned tomorrow, so the
   * sitting in which the reader actually saw the answer never once asked them to produce it.
   *
   * It must not touch `ReviewItems`, and that is the whole of the design. The schedule for a
   * missed item is already set — tomorrow — and grading this as an outcome would overwrite the
   * one-day interval with a fortnight on the strength of an answer given a minute after seeing
   * the answer. It would also count a second `reviewCount`, move the ladder, and let a rehearsal
   * graduate an item off its learning steps. So: mark it, say how it went, write one event for
   * the record, and leave the row exactly as the real answer left it.
   *
   * Guarded rather than trusted, because the client asks for it: only an item answered within
   * the last few hours and not answered *well* can be practised. Otherwise it is a free way to
   * be marked with no consequence, which is a different feature and not this one.
   */
  if (practice) {
    const recent =
      item.lastReviewedAt != null &&
      Date.now() - item.lastReviewedAt.getTime() <= REVIEW_PRACTICE_WINDOW_MS;
    if (!recent || item.lastOutcome === 'recalled') {
      return { status: 409, body: { error: 'Not offered', code: 'REVIEW_PRACTICE_NOT_OFFERED' } };
    }

    await recordReviewEvent(auth.userId, item, 'practiced', {
      attempt,
      rungKey: askedKey,
      attemptNumber,
      graded: graded != null,
    });

    const practiceTruth =
      (await verseTruthFor(item, auth.userId)) ?? (await chapterTruthFor(item, auth.userId));

    return { status: 200, body: {
      success: true,
      practice: true,
      outcome: verdict ?? outcome,
      correct: graded ? graded.correct : undefined,
      finalized: true,
      ...(graded && !graded.correct && graded.correctAnswer
        ? { correctAnswer: graded.correctAnswer }
        : {}),
      ...(graded?.parts ? { parts: graded.parts } : {}),
      ...(graded?.reached ? { reached: graded.reached } : {}),
      attempts: { used: attemptNumber, total: maxAttempts },
      ...(practiceTruth ? { truth: { verseText: practiceTruth } } : {}),
      /* The schedule the real answer set, unchanged and restated — so the card can say when
         this comes back without implying that the rehearsal moved it. */
      next: {
        intervalDays: item.intervalDays,
        dueAt: item.dueAt.toISOString(),
        recallState: item.recallState,
        label: describeNextReturn(item.intervalDays),
      },
    } };
  }

  /*
   * The verse a rung withheld, handed back now that the question is answered. Read from the
   * item as it was asked, not as it will be — the outcome moves it to the next rung, and the
   * verse owed is the one just answered about. Started here so it loads while the outcome is
   * written rather than after.
   */
  const truthPending = verseTruthFor(item, auth.userId)
    .then(async (verse) => verse ?? (await chapterTruthFor(item, auth.userId)))
    // Never left unhandled if the write below throws first; a missing truth is a card without it.
    .catch(() => null);

  const { item: applied, nextReturnDays, leech, stalled } = await applyReviewOutcome(
    auth.userId,
    item,
    verdict ?? outcome,
    attempt,
    new Date(),
    // The rung that was asked, resolved the way the list resolved it — not the client's claim.
    askedKey,
    /*
     * How it was reached, so the log can tell "wrong twice" from "gave up on the first go".
     * `graded != null` is the marked/self-judged split: a rung with no answer key produces no
     * grading result at all, and false would claim it was marked and failed.
     */
    { attemptNumber, graded: graded != null },
  );

  /*
   * Difficulty goes down on its own, the way it goes up on its own.
   *
   * A miss that made the item a leech — four lapses, or never once recalled — used to hand the
   * reader a card saying "This way of asking is not landing. Try a different one?" with a
   * "Make it easier" button. That is the engine asking permission to do its job. The whole
   * point of a ladder that climbs on clean recalls is that it should also step back on
   * repeated misses without being told; a reader who has just got something wrong four times
   * is the last person who should be handed a decision about it.
   *
   * So the step back is applied here, silently, and the next asking is simply easier. The
   * flags still go out so the card can say nothing about it on purpose rather than by accident.
   */
  const updated = leech ? (await stepBackReviewItem(auth.userId, applied)) ?? applied : applied;

  /*
   * The row as it will be asked next, built only when the page will ask it again.
   *
   * Its one reader is the dock's re-ask: a graded miss comes back once at the tail of the
   * sitting, wearing the question built from the post-answer row (see `shouldReaskInSitting`).
   * Every other answer threw the view away — and building it is the heaviest step left in this
   * route (framing, node states, thread titles, the note label pool), so a right answer waited
   * on a second of work nobody read before the card could say it was right.
   */
  const willReask = graded != null && REVIEW_REASK_OUTCOMES.has(verdict ?? outcome);
  const [truth, view] = await Promise.all([
    truthPending,
    willReask
      ? buildReviewItemViews(auth.userId, [updated]).then(([built]) => built)
      : Promise.resolve(undefined),
  ]);

  return { status: 200, body: {
    success: true,
    /*
     * What was actually recorded, which on a graded rung is not what the page sent.
     *
     * The page has no answer key, so it sends `almost` and lets the server mark the tap. It
     * then told the reader "Almost." whichever way the marking went — a right answer on every
     * graded rung read as a near miss.
     */
    outcome: verdict ?? outcome,
    correct: graded ? graded.correct : undefined,
    finalized: true,
    // Shown only once the question is over, and only where the answer was one of the options:
    // the rungs built out of the verse hand back the verse itself instead.
    ...(graded && !graded.correct && graded.correctAnswer
      ? { correctAnswer: graded.correctAnswer }
      : {}),
    ...(graded?.parts ? { parts: graded.parts } : {}),
    ...(graded?.reached ? { reached: graded.reached } : {}),
    attempts: { used: attemptNumber, total: maxAttempts },
    ...(view ? { item: view } : {}),
    ...(truth ? { truth: { verseText: truth } } : {}),
    ...(leech ? { leech: true, stalled } : {}),
    next: {
      intervalDays: nextReturnDays,
      dueAt: updated.dueAt.toISOString(),
      recallState: updated.recallState,
      // The one line the session shows afterwards, phrased once on the server so web and
      // native cannot drift on how a fortnight is described.
      label: describeNextReturn(nextReturnDays),
    },
  } };
}

route.post('/api/review/items/:id/defer', requireAuth, rateLimit('write'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const item = await getReviewItem(auth.userId, c.req.param('id') ?? '', reviewScopeOf(c));
    if (!item) return c.json({ error: 'Review item not found', code: 'REVIEW_ITEM_NOT_FOUND' }, 404);
    const updated = await deferReviewItem(auth.userId, item);
    return c.json({ success: true, dueAt: updated.dueAt.toISOString() });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/items/:id/defer', action: 'review_defer' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * What the reader thought of the question, as distinct from how the recall went.
 *
 * Filed against `ReviewItems.lastRungKey` rather than a fresh resolution. `applyReviewOutcome`
 * writes that column moments earlier, and the vote is only ever cast from the result card — so
 * the column names the question the reader actually saw, while re-resolving would name whatever
 * the *current* preferences produce. That distinction is the whole point of the write: a vote
 * recorded against the wrong rung would quiet a family the reader never complained about.
 *
 * Nothing here invalidates a query. The sitting is a fixed set of questions on purpose, and the
 * item just voted on is not in what is left of it: the vote is cast from its result card, an
 * answered item drops out of today's sitting (`todaySitting`), and the practice re-ask is off. So
 * there is no queued question for this item to rebuild; the server forgets its memoised material
 * (`reviewDislikeRowsFor`), and the next time the item is composed it walks past the rung — and,
 * on the third item, the family is quieted too.
 */
route.post('/api/review/items/:id/feedback', requireAuth, rateLimit('write'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const item = await getReviewItem(auth.userId, c.req.param('id') ?? '', reviewScopeOf(c));
    if (!item) return c.json({ error: 'Review item not found', code: 'REVIEW_ITEM_NOT_FOUND' }, 404);

    const body = await c.req.json();
    const vote = typeof body?.vote === 'string' ? body.vote : '';
    if (vote !== 'liked' && vote !== 'disliked') {
      return c.json({ error: 'Unknown vote', code: 'REVIEW_FEEDBACK_INVALID' }, 400);
    }

    const rungKey = item.lastRungKey ?? null;
    await recordReviewEvent(auth.userId, item, vote, { rungKey });

    if (vote !== 'disliked') return c.json({ success: true, offerSettings: false, family: null });

    /*
     * Re-read past the per-request memo, since the row we just wrote is the one that might have
     * reached the threshold. Repeat votes on one item cannot inflate the count — it is distinct
     * review items that are counted — so no idempotency guard is needed for correctness.
     */
    const rows = await reviewDislikeRowsFor(auth.userId);
    const { family, offerSettings } = describeDislike(rungKey, rows);
    return c.json({
      success: true,
      offerSettings,
      family: family ? { id: family, label: REVIEW_EXERCISE_FAMILIES[family].label } : null,
    });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/items/:id/feedback', action: 'review_feedback' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

route.post('/api/review/items/:id/status', requireAuth, rateLimit('write'), requireReviewAccess(), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const item = await getReviewItem(auth.userId, c.req.param('id') ?? '', reviewScopeOf(c));
    if (!item) return c.json({ error: 'Review item not found', code: 'REVIEW_ITEM_NOT_FOUND' }, 404);

    const body = await c.req.json();
    const status = typeof body?.status === 'string' ? body.status : '';
    if (!isReviewItemStatus(status)) {
      return c.json({ error: 'Unknown status', code: 'REVIEW_STATUS_INVALID' }, 400);
    }

    const updated = await setReviewItemStatus(auth.userId, item, status);
    return c.json({
      success: true,
      item: (await buildReviewItemViews(auth.userId, [updated]))[0],
    });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/items/:id/status', action: 'review_status' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * The sample, for an account without Review. Authenticated, rate-limited, and deliberately
 * not behind `requireFeature`: the point is to show the thing to someone who has not paid for
 * it. It reads and marks; it never writes — no item, no event, no schedule.
 *
 * `day` is the reader's local day, sent by the page: the seed is per reader per day, and the
 * server cannot know which day it is where they are.
 */
route.get('/api/review/sample', requireAuth, rateLimit('read'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const day = sampleDayFrom(c.req.query('day'));
    const sample = await buildReviewSample(
      auth.userId,
      day,
      sampleTranslationFrom(c.req.query('translation')),
      sampleExerciseFrom(c.req.query('exercise')),
    );
    return c.json({ success: true, sample });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/sample', action: 'review_sample' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/** A translation the app actually has, or NET. Never the raw query value: it reaches a file read. */
function sampleTranslationFrom(value: unknown): string {
  const id = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return TRANSLATION_ORDER.includes(id) ? id : 'NET';
}

function sampleExerciseFrom(value: unknown): SampleExercise {
  return isSampleExercise(value) ? value : DEFAULT_SAMPLE_EXERCISE;
}

/**
 * The paid rung each sample exercise stands in for, so `maxAttemptsFor` gives it the same number
 * of goes the real thing gets: three where the reader types, two where they tap.
 */
const SAMPLE_PROMPT_KEYS: Record<SampleExercise, ReviewPromptKey> = {
  blanks: 'verse.rebuild',
  letters: 'verse.initials',
  order: 'verse.sequence',
  next: 'verse.next',
};

route.post('/api/review/sample/answer', requireAuth, rateLimit('write'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const body = await c.req.json();
    const day = sampleDayFrom(typeof body?.day === 'string' ? body.day : undefined);
    const translation = sampleTranslationFrom(body?.translation);
    const kind = sampleExerciseFrom(body?.exercise);
    // The same attempt rule the paid rung of this kind gets: two goes on a tap, three on typing.
    const sampleAttempts = maxAttemptsFor(SAMPLE_PROMPT_KEYS[kind]);
    const attemptNumber = Number.isInteger(body?.attemptNumber)
      ? Math.max(1, Math.min(sampleAttempts, body.attemptNumber))
      : 1;
    /*
     * Bounded exactly as the outcome route bounds the same fields. A sample is unauthenticated
     * only in the sense that it is unpaid; everything else about it is a real request.
     */
    const answer: SampleAnswer = {
      words: Array.isArray(body?.words)
        ? body.words
            .filter((w: unknown) => typeof w === 'string')
            .slice(0, MAX_CLOZE_BLANKS)
            .map((w: string) => w.slice(0, MAX_CLOZE_WORD_LENGTH))
        : undefined,
      text: typeof body?.text === 'string' ? body.text.slice(0, MAX_ATTEMPT_LENGTH) : undefined,
      order: Array.isArray(body?.order)
        ? body.order
            .filter((n: unknown) => Number.isInteger(n))
            .slice(0, MAX_ORDER_POSITIONS)
            .map((n: number) => Math.max(0, Math.min(MAX_ORDER_POSITIONS, n)))
        : undefined,
      option: typeof body?.option === 'string' ? body.option.slice(0, MAX_ATTEMPT_LENGTH) : undefined,
    };
    const graded = await gradeReviewSample(auth.userId, day, answer, translation, kind);
    if (!graded) return c.json({ error: 'No sample today', code: 'REVIEW_SAMPLE_UNAVAILABLE' }, 404);
    // A miss with a go left keeps the question up and shows nothing; only the final answer
    // brings the verse out.
    if (!graded.correct && attemptNumber < sampleAttempts) {
      return c.json({ success: true, correct: false, finalized: false, attemptsLeft: sampleAttempts - attemptNumber });
    }
    return c.json({
      success: true,
      correct: graded.correct,
      finalized: true,
      reference: graded.reference,
      verseText: graded.verseText,
    });
  } catch (error) {
    const standardError = handleAPIError(error, { endpoint: '/api/review/sample/answer', action: 'review_sample_answer' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/** `YYYY-MM-DD` from the page, or today in UTC when it is missing or malformed. */
function sampleDayFrom(raw: string | undefined): string {
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : new Date().toISOString().slice(0, 10);
}

export default route;
