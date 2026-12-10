/**
 * Publish a study plan from your own study into a church channel you lead.
 * See `server/utils/study-plan-publish.ts`.
 *
 * Endpoints:
 *   GET  /api/church/publish-plan/channels?threadId=
 *        The church channels the caller leads, for the "Publish to a channel" menu. With a
 *        threadId (the caller's own plan), each channel says whether it already holds this
 *        plan, whether it is waiting there (for review, or for its time), and whether the
 *        caller's church reviews posts first, so the menu can say so before the tap.
 *   POST /api/threads/:threadId/publish-to-channel
 *        body { channelSpaceId: string, publishAt?: ISO string | null }
 *        Publishes now, or, with a time ahead or when the church reviews this person's posts
 *        first, writes a plan submission (`ChurchContentSubmissions.planThreadId`) that goes
 *        live on approval or at its time. Answers { status: 'published' | 'scheduled' |
 *        'in_review', ... }.
 */
import { Hono } from 'hono';
import { db, first, ChurchContentSubmissions, SpaceMemberships, Spaces, Threads, and, eq, inArray, isNull, isNotNull, or } from '../db';
import { getAuthenticatedAuth, requireAuth, requireParam } from '../middleware/auth';
import { rateLimit } from '@/utils/rate-limit';
import { handleAPIError } from '@/utils/error-handling';
import { resolveChurchOrgAccess, type ChurchOrgAccessRule } from '../utils/church-org-access';
import {
  OPEN_SUBMISSION_STATUSES,
  contentApprovalRequired,
  parsePublishAt,
  planSubmission,
  publishSubmission,
} from '../utils/church-content';
import { isUniqueViolationError } from '../utils/db-errors';
import {
  announceChannelUpdate,
  decidePlanPublishToChannel,
  firstPublishableStepId,
  loadPlanPublishContext,
  publishPlanToChannel,
} from '../utils/study-plan-publish';

const app = new Hono();

const normalizeSpaceId = (id: string) => (id.startsWith('space_') ? id : `space_${id}`);

const PUBLISH_RULE: ChurchOrgAccessRule = {
  capability: 'publish',
  code: 'CHURCH_PUBLISH_FORBIDDEN',
  staffError: 'Only church staff can publish into a channel',
  roleError: 'Your role does not include publishing',
  sponsorshipGated: true,
};

app.get('/api/church/publish-plan/channels', requireAuth, async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    /* Channels this person owns or holds a leader row in. Staff sync grants those rows by
       ministry scope, so a scoped teacher sees only their own ministry's channels. */
    const rows = await db
      .select({ id: Spaces.id, title: Spaces.title, orgId: Spaces.orgId })
      .from(Spaces)
      .leftJoin(
        SpaceMemberships,
        and(eq(SpaceMemberships.spaceId, Spaces.id), eq(SpaceMemberships.userId, auth.userId)),
      )
      .where(
        and(
          eq(Spaces.type, 'public'),
          isNotNull(Spaces.orgId),
          isNull(Spaces.deletedAt),
          or(eq(Spaces.userId, auth.userId), inArray(SpaceMemberships.role, ['owner', 'leader'])),
        ),
      );
    const seen = new Set<string>();
    const unique = rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));

    /* Where this plan already went: the caller's own copies of it (`copiedFromThreadId`).
       Scoped to the caller, so a plan id names nothing of anyone else's. */
    const sourceThreadId = (c.req.query('threadId') ?? '').trim();
    const published = sourceThreadId
      ? await db
          .select({ id: Threads.id, spaceId: Threads.spaceId, currentNoteId: Threads.sequenceCurrentNoteId })
          .from(Threads)
          .where(and(eq(Threads.userId, auth.userId), eq(Threads.copiedFromThreadId, sourceThreadId)))
      : [];
    const copyBySpace = new Map(published.filter((row) => row.spaceId).map((row) => [row.spaceId!, row]));
    // And where it is waiting: for a pastor, or for its time.
    const waiting = sourceThreadId
      ? await db
          .select({
            id: ChurchContentSubmissions.id,
            channelSpaceId: ChurchContentSubmissions.channelSpaceId,
            status: ChurchContentSubmissions.status,
            publishAt: ChurchContentSubmissions.publishAt,
          })
          .from(ChurchContentSubmissions)
          .where(
            and(
              eq(ChurchContentSubmissions.authorUserId, auth.userId),
              eq(ChurchContentSubmissions.planThreadId, sourceThreadId),
              inArray(ChurchContentSubmissions.status, OPEN_SUBMISSION_STATUSES),
            ),
          )
      : [];
    const waitingBySpace = new Map(waiting.map((row) => [row.channelSpaceId, row]));

    const approvalByOrg = new Map<string, boolean>();
    for (const orgId of new Set(unique.map((row) => row.orgId).filter((id): id is string => Boolean(id)))) {
      approvalByOrg.set(orgId, await contentApprovalRequired(auth.userId, orgId));
    }

    const channels = unique.map((row) => {
      const copy = copyBySpace.get(row.id);
      return {
        id: row.id,
        title: row.title,
        orgId: row.orgId,
        approvalRequired: row.orgId ? approvalByOrg.get(row.orgId) === true : false,
        publishedCopy: copy ? { threadId: copy.id, firstNoteId: copy.currentNoteId } : null,
        pending: (() => {
          const open = waitingBySpace.get(row.id);
          return open ? { submissionId: open.id, status: open.status, publishAt: open.publishAt } : null;
        })(),
      };
    });
    return c.json({ channels }, 200, { 'Cache-Control': 'private, no-cache' });
  } catch (error) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/church/publish-plan/channels',
      action: 'list_publish_plan_channels',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

app.post('/api/threads/:threadId/publish-to-channel', requireAuth, rateLimit('write'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const threadId = requireParam(c, 'threadId');
    const body = (await c.req.json().catch(() => ({}))) as { channelSpaceId?: string; publishAt?: unknown };
    const rawChannel = (body.channelSpaceId ?? '').trim();
    if (!rawChannel) return c.json({ error: 'Pick a channel to publish into', code: 'CHANNEL_REQUIRED' }, 400);
    const channelSpaceId = normalizeSpaceId(rawChannel);
    const now = new Date();

    const context = await loadPlanPublishContext(auth.userId, threadId, channelSpaceId);
    const { thread, channel } = context;

    /* Staff first, before anything reveals whether the church lapsed. */
    if (channel?.orgId && channel.type === 'public' && !channel.deletedAt) {
      const gate = await resolveChurchOrgAccess(auth.userId, channel.orgId, PUBLISH_RULE);
      if (!gate.ok) {
        // A non-staffer learns nothing about the channel.
        const status = gate.code === 'CHURCH_STAFF_REQUIRED' || gate.code === 'CHURCH_NOT_FOUND' ? 404 : gate.status;
        const code = status === 404 ? 'CHANNEL_NOT_FOUND' : gate.code;
        const error = status === 404 ? 'Channel not found' : gate.error;
        return c.json({ error, code }, status);
      }
    }

    const decision = decidePlanPublishToChannel({ actorId: auth.userId, ...context });
    if (!decision.ok) return c.json({ error: decision.error, code: decision.code }, decision.status);

    /* Now, at a time ahead (Later), or to a pastor first (Send for review): the same rule a
       note follows (`planSubmission`). Approval wins over a time; the time rides along. */
    const when = parsePublishAt(body.publishAt ?? null, now);
    if (!when.ok) return c.json({ error: when.error, code: 'INVALID_PUBLISH_AT' }, 400);
    const approvalRequired = await contentApprovalRequired(auth.userId, channel!.orgId!);
    const plan = planSubmission({ approvalRequired, publishAt: when.publishAt });

    const open = await openPlanSubmission(auth.userId, threadId, channelSpaceId);

    if (plan === 'publish_now') {
      // Something already waiting for this channel goes out through its own row, so it is claimed once.
      if (open) {
        const outcome = await publishSubmission(open.id, now);
        if (!outcome.ok) return c.json({ error: outcome.error, code: outcome.code }, 409);
        return c.json({ success: true, status: 'published', ...(await copyIn(auth.userId, threadId, channelSpaceId)) });
      }
      const result = await publishPlanToChannel({ source: thread!, actorId: auth.userId, channelSpaceId });
      if (!result.alreadyPublished) await announceChannelUpdate(auth.userId, channelSpaceId);
      return c.json({ success: true, status: 'published', ...result });
    }

    // Already live there: nothing to wait for.
    const live = await copyIn(auth.userId, threadId, channelSpaceId);
    if (live) return c.json({ success: true, status: 'published', ...live });

    const firstStepId = await firstPublishableStepId(thread!.sequenceNoteIds, auth.userId);
    if (!firstStepId) {
      return c.json({ error: 'This plan has no steps to publish yet', code: 'PLAN_HAS_NO_STEPS' }, 400);
    }

    // One open submission per plan per channel: a second Later or Send for review changes the first.
    if (open) {
      const status = open.status === 'scheduled' && open.reviewedAt ? 'scheduled' : plan;
      await db
        .update(ChurchContentSubmissions)
        .set({ status, publishAt: when.publishAt, updatedAt: now })
        .where(eq(ChurchContentSubmissions.id, open.id));
      return c.json({ success: true, status, submissionId: open.id, channelSpaceId, publishAt: when.publishAt });
    }
    const id = `ccs_${crypto.randomUUID()}`;
    try {
      await db.insert(ChurchContentSubmissions).values({
        id,
        orgId: channel!.orgId!,
        channelSpaceId,
        noteId: firstStepId,
        planThreadId: threadId,
        authorUserId: auth.userId,
        status: plan,
        publishAt: when.publishAt,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      // The first step is already waiting on its own for this channel (the open-row index).
      if (isUniqueViolationError(error)) {
        return c.json({ error: 'The first step of this plan is already waiting for this channel on its own', code: 'STEP_ALREADY_WAITING' }, 409);
      }
      throw error;
    }
    return c.json({ success: true, status: plan, submissionId: id, channelSpaceId, publishAt: when.publishAt });
  } catch (error) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/threads/[threadId]/publish-to-channel',
      action: 'publish_study_plan_to_channel',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/** This author's open submission of this plan for this channel, if any. */
async function openPlanSubmission(userId: string, planThreadId: string, channelSpaceId: string) {
  return first(
    await db
      .select({ id: ChurchContentSubmissions.id, status: ChurchContentSubmissions.status, reviewedAt: ChurchContentSubmissions.reviewedAt })
      .from(ChurchContentSubmissions)
      .where(
        and(
          eq(ChurchContentSubmissions.authorUserId, userId),
          eq(ChurchContentSubmissions.planThreadId, planThreadId),
          eq(ChurchContentSubmissions.channelSpaceId, channelSpaceId),
          inArray(ChurchContentSubmissions.status, OPEN_SUBMISSION_STATUSES),
        ),
      )
      .limit(1),
  );
}

/** The caller's copy of this plan in this channel, shaped like a publish result, or null. */
async function copyIn(userId: string, sourceThreadId: string, channelSpaceId: string) {
  const copy = first(
    await db
      .select({ id: Threads.id, firstNoteId: Threads.sequenceCurrentNoteId })
      .from(Threads)
      .where(
        and(
          eq(Threads.userId, userId),
          eq(Threads.copiedFromThreadId, sourceThreadId),
          eq(Threads.spaceId, channelSpaceId),
        ),
      )
      .limit(1),
  );
  return copy
    ? { threadId: copy.id, channelSpaceId, noteCount: 0, alreadyPublished: true, pinned: false, firstNoteId: copy.firstNoteId ?? null }
    : null;
}

export default app;
