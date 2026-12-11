/**
 * Publish a study plan from your own study into a church channel.
 *
 * The reverse of the curriculum handoff in `study-plan-copy.ts`. A staffer adds a plan to My
 * Home (from Discover, a shared link, or one they wrote) and wants their congregation to walk
 * it. Publishing makes an independent copy in the channel: a sequence Thread whose steps are
 * the staffer's own new notes, live in the channel through `SpaceNotes` rows. The Home plan
 * stays theirs and untouched, the same "every copy is independent" rule as everywhere else.
 *
 * Decisions worth naming:
 *
 *   - **A copy, not a move.** Moving the Home Thread would take the staffer's own progress and
 *     notes with it, and a plan from Discover would stop being theirs to walk.
 *   - **One publish per plan per channel.** The copy carries `copiedFromThreadId` = the Home
 *     plan, so `Threads_copiedFromThread_space_unique` makes a second tap into the same channel
 *     a no-op that points at the copy already there, while another channel gets its own copy
 *     (Derek, Dec 10 2026, canvas "How a published study plan reaches the congregation": A). The
 *     source is a personal Thread, so `resolveSourcePlan` never treats it as a church plan and
 *     no "your church updated this plan" prompt appears.
 *   - **Approval and Later go through a submission.** With `Churches.contentApproval` on, or a
 *     time ahead, the route writes a `ChurchContentSubmissions` row with `planThreadId`, and
 *     `publishSubmission` (church-content.ts) calls `publishPlanSubmission` here when it goes
 *     live: on approval, at its time, or on Publish now.
 *   - **Every step lands at once.** Members walk the plan at their own pace (Derek, Nov 26 2026).
 */
import { db, first, Notes, SpaceMemberships, Spaces, Threads, UserMetadata, and, eq, inArray } from '../db';
import { nowISO } from '../db/dates';
import { generateThreadId } from '@/utils/ids';
import { ensurePersonalHomeSpace } from './ensure-personal-home-space';
import { getEffectiveHighestSimpleNoteId } from './highest-simple-note-id';
import { isUniqueViolationError } from './db-errors';
import { broadcastInvalidation } from './realtime';
import { staffLeadsChannel } from './church-review-access';
import { parseSequenceNoteIds, serializeSequenceNoteIds } from './thread-sequence';
import {
  buildCopiedStepRows,
  ensureUserMetadata,
  insertCopiedStepsInTx,
  orderedCopySteps,
  postProcessCopiedSteps,
} from './study-plan-copy';

export type PlanPublishDecision =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404 | 409; code: string; error: string };

/**
 * Whether this publish may happen. Pure; the route supplies what it looked up.
 *
 * The source must be the caller's own study plan in their own study (no space, or their
 * personal Home). The target must be a live church channel the caller leads.
 */
export function decidePlanPublishToChannel(input: {
  actorId: string;
  thread: { userId: string; mode: string; spaceId: string | null } | null;
  sourceSpaceType: string | null;
  channel: { type: string | null; orgId: string | null; deletedAt: unknown } | null;
  callerLeadsChannel: boolean;
}): PlanPublishDecision {
  const { thread, channel } = input;
  if (!thread || thread.userId !== input.actorId) {
    return { ok: false, status: 404, code: 'STUDY_PLAN_NOT_FOUND', error: 'That study plan is no longer available' };
  }
  if (thread.mode !== 'sequence') {
    return { ok: false, status: 400, code: 'NOT_A_STUDY_PLAN', error: 'Only a study plan can be published this way' };
  }
  if (thread.spaceId && input.sourceSpaceType !== 'personal') {
    return {
      ok: false,
      status: 400,
      code: 'NOT_IN_YOUR_STUDY',
      error: 'Only a study plan in your own study can be published to a channel',
    };
  }
  if (!channel || channel.deletedAt || channel.type !== 'public' || !channel.orgId) {
    return { ok: false, status: 404, code: 'CHANNEL_NOT_FOUND', error: 'Channel not found' };
  }
  // Same 404 for a channel they don't lead: never "exists, but not yours".
  if (!input.callerLeadsChannel) {
    return { ok: false, status: 404, code: 'CHANNEL_NOT_FOUND', error: 'Channel not found' };
  }
  return { ok: true };
}

export type PlanPublishSource = {
  id: string;
  title: string;
  subtitle: string | null;
  color: string | null;
  userId: string;
  spaceId: string | null;
  mode: string;
  sequenceNoteIds: string | null;
};

/** What `decidePlanPublishToChannel` needs, looked up. */
export async function loadPlanPublishContext(actorId: string, threadId: string, channelSpaceId: string) {
  const [thread, channel] = await Promise.all([
    db
      .select({
        id: Threads.id,
        title: Threads.title,
        subtitle: Threads.subtitle,
        color: Threads.color,
        userId: Threads.userId,
        spaceId: Threads.spaceId,
        mode: Threads.mode,
        sequenceNoteIds: Threads.sequenceNoteIds,
      })
      .from(Threads)
      .where(eq(Threads.id, threadId))
      .limit(1)
      .then(first),
    db
      .select({ type: Spaces.type, orgId: Spaces.orgId, deletedAt: Spaces.deletedAt, title: Spaces.title })
      .from(Spaces)
      .where(eq(Spaces.id, channelSpaceId))
      .limit(1)
      .then(first),
  ]);
  const sourceSpace = thread?.spaceId
    ? first(await db.select({ type: Spaces.type, userId: Spaces.userId }).from(Spaces).where(eq(Spaces.id, thread.spaceId)).limit(1))
    : null;
  // A personal space only counts as "your own study" when it is yours.
  const sourceSpaceType = sourceSpace && sourceSpace.userId === actorId ? sourceSpace.type : null;
  const callerLeadsChannel = channel ? await staffLeadsChannel(actorId, channelSpaceId) : false;
  return {
    thread: (thread ?? null) as PlanPublishSource | null,
    channel: channel ?? null,
    sourceSpaceType,
    callerLeadsChannel,
  };
}

/** Tell the channel's followers (and the publisher) that it changed. */
export async function announceChannelUpdate(actorId: string, channelSpaceId: string): Promise<void> {
  const recipients = await db
    .select({ userId: SpaceMemberships.userId })
    .from(SpaceMemberships)
    .where(eq(SpaceMemberships.spaceId, channelSpaceId));
  for (const recipientId of new Set([actorId, ...recipients.map((row) => row.userId)])) {
    broadcastInvalidation(recipientId, { type: 'space:updated', id: channelSpaceId });
  }
}

/** The first step of the caller's plan that can be published, or null when there is none. */
export async function firstPublishableStepId(sequenceNoteIds: string | null, actorId: string): Promise<string | null> {
  return (await loadOwnSteps(sequenceNoteIds, actorId))[0]?.id ?? null;
}

/**
 * A plan submission going live: the same checks as a tap, as its author, then the copy.
 * Approval is not asked again; the submission is the approval (or never needed one).
 */
export async function publishPlanSubmission(input: {
  authorUserId: string;
  planThreadId: string;
  channelSpaceId: string;
}): Promise<{ ok: true; result: PlanPublishResult } | { ok: false; code: string; error: string }> {
  const context = await loadPlanPublishContext(input.authorUserId, input.planThreadId, input.channelSpaceId);
  const decision = decidePlanPublishToChannel({ actorId: input.authorUserId, ...context });
  if (!decision.ok) return { ok: false, code: decision.code, error: decision.error };
  const result = await publishPlanToChannel({
    source: context.thread!,
    actorId: input.authorUserId,
    channelSpaceId: input.channelSpaceId,
  });
  if (!result.alreadyPublished) await announceChannelUpdate(input.authorUserId, input.channelSpaceId);
  return { ok: true, result };
}

/** The caller's own steps, in plan order, skipping locked notes. */
async function loadOwnSteps(sequenceNoteIds: string | null, actorId: string) {
  const sequence = parseSequenceNoteIds(sequenceNoteIds);
  if (sequence.length === 0) return [];
  const rows = await db
    .select({
      id: Notes.id,
      title: Notes.title,
      content: Notes.content,
      noteType: Notes.noteType,
      userId: Notes.userId,
      currentVersionId: Notes.currentVersionId,
    })
    .from(Notes)
    .where(and(inArray(Notes.id, sequence), eq(Notes.userId, actorId), eq(Notes.contentEncrypted, false)));
  return orderedCopySteps(sequence, rows);
}

export type PlanPublishResult = {
  threadId: string;
  channelSpaceId: string;
  noteCount: number;
  /** This person had already published this plan into this channel; nothing new was made. */
  alreadyPublished: boolean;
  pinned: boolean;
  /** The copy's first step, which the success toast's Open goes to. */
  firstNoteId: string | null;
};

async function findExistingPublish(actorId: string, sourceThreadId: string, channelSpaceId: string) {
  return first(
    await db
      .select({ id: Threads.id, spaceId: Threads.spaceId, firstNoteId: Threads.sequenceCurrentNoteId })
      .from(Threads)
      .where(
        and(
          eq(Threads.userId, actorId),
          eq(Threads.copiedFromThreadId, sourceThreadId),
          eq(Threads.spaceId, channelSpaceId),
        ),
      )
      .limit(1),
  );
}

/** Publish a Home study plan into a channel. Callers must have run `decidePlanPublishToChannel`. */
export async function publishPlanToChannel(input: {
  source: { id: string; title: string; subtitle: string | null; color: string | null; sequenceNoteIds: string | null };
  actorId: string;
  channelSpaceId: string;
}): Promise<PlanPublishResult> {
  const { source, actorId, channelSpaceId } = input;

  const existing = await findExistingPublish(actorId, source.id, channelSpaceId);
  if (existing) {
    return {
      threadId: existing.id,
      channelSpaceId: existing.spaceId ?? channelSpaceId,
      noteCount: 0,
      alreadyPublished: true,
      pinned: false,
      firstNoteId: existing.firstNoteId ?? null,
    };
  }

  const steps = await loadOwnSteps(source.sequenceNoteIds, actorId);
  await ensureUserMetadata(actorId);
  const homeSpaceId = await ensurePersonalHomeSpace(actorId);
  const effectiveHighest = await getEffectiveHighestSimpleNoteId(actorId);

  const threadId = generateThreadId();
  const now = nowISO();
  const noteRows = buildCopiedStepRows({ steps, threadId, homeSpaceId, actorId, base: Date.now() });
  const newIds = noteRows.map((row) => row.id);

  let pinned = false;
  try {
    await db.transaction(async (tx) => {
      const locked = first(
        await tx.select().from(UserMetadata).where(eq(UserMetadata.userId, actorId)).for('update').limit(1),
      );
      if (!locked) throw new Error('User metadata missing during study plan publish');

      // Pin only into a vacancy: never take a congregation off what it is mid-way through.
      const pinnedNow = first(
        await tx
          .select({ id: Threads.id })
          .from(Threads)
          .where(and(eq(Threads.spaceId, channelSpaceId), eq(Threads.isPinned, true)))
          .limit(1),
      );
      pinned = !pinnedNow;

      // First write: it carries the dedupe index's columns, so a racing second tap fails here.
      await tx.insert(Threads).values({
        id: threadId,
        title: source.title,
        subtitle: source.subtitle,
        spaceId: channelSpaceId,
        userId: actorId,
        color: source.color || 'paper',
        isPublic: false,
        isPinned: pinned,
        order: 0,
        mode: 'sequence',
        sequenceNoteIds: serializeSequenceNoteIds(newIds),
        sequenceCurrentNoteId: newIds[0] ?? null,
        createdAt: now,
        updatedAt: now,
        lastVisited: now,
        copiedFromThreadId: source.id,
        copiedFromAuthorId: actorId,
      });

      const firstSimple = await insertCopiedStepsInTx(tx, {
        noteRows,
        actorId,
        threadId,
        targetSpaceId: channelSpaceId,
        now,
        highestSimpleNoteId: Math.max(effectiveHighest, locked.highestSimpleNoteId ?? 0),
      });
      if (noteRows.length > 0) {
        await tx
          .update(UserMetadata)
          .set({ highestSimpleNoteId: firstSimple + noteRows.length - 1, updatedAt: now })
          .where(eq(UserMetadata.userId, actorId));
      }
    });
  } catch (error) {
    if (!isUniqueViolationError(error)) throw error;
    const raced = await findExistingPublish(actorId, source.id, channelSpaceId);
    if (!raced) throw error;
    return {
      threadId: raced.id,
      channelSpaceId: raced.spaceId ?? channelSpaceId,
      noteCount: 0,
      alreadyPublished: true,
      pinned: false,
      firstNoteId: raced.firstNoteId ?? null,
    };
  }

  await postProcessCopiedSteps(noteRows, actorId, threadId);

  return {
    threadId,
    channelSpaceId,
    noteCount: noteRows.length,
    alreadyPublished: false,
    pinned,
    firstNoteId: newIds[0] ?? null,
  };
}
