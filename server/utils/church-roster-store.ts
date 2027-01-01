/**
 * A church's staff list, kept in Harvous's own database (`ChurchStaff*`) instead of a Clerk
 * organization. First step of leaving Clerk; see docs/CLERK_EXIT.md.
 *
 * Off unless `CHURCH_ROSTER=harvous`. `clerk-org.ts` stays the one door every caller uses and
 * hands over to this file per church, so nothing else has to know which side holds the list.
 *
 * With the setting on, the first time a church's roster is needed it is copied from Clerk, once,
 * and Clerk is never read for that church again. Turning the setting back off returns to Clerk's
 * copy, which won't have anything changed since: an undo for the first hours, not a way of life.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  db, first, sql, and, eq, gt, lte,
  Churches, ChurchStaff, ChurchStaffInvites, ChurchStaffRosters, UserMetadata,
} from '../db';
import {
  CLERK_ORG_ADMIN_ROLE,
  CLERK_ORG_MEMBER_ROLE,
  CLERK_ORG_STAFF_CAP,
  ClerkOrgInviteError,
  invalidateClerkOrgMemberships,
  type ClerkOrgInvitation,
  type ClerkOrgMember,
} from './clerk-org';
import { isPgUndefinedRelation } from './pg-undefined-relation';
import { isUniqueViolation } from './db-unique-violation';
import { sendChurchStaffInviteEmail } from './church-staff-invite-email';

/** Same as Clerk's own organization invites. */
const INVITE_DAYS = 30;
const inviteExpiry = (from: Date) => new Date(from.getTime() + INVITE_DAYS * 86_400_000);
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** Rosters never move back, so a church seen here once needs no second lookup. */
const known = new Set<string>();

async function hasRoster(orgId: string): Promise<boolean> {
  if (known.has(orgId)) return true;
  const row = first(
    await db.select({ orgId: ChurchStaffRosters.orgId }).from(ChurchStaffRosters).where(eq(ChurchStaffRosters.orgId, orgId)).limit(1),
  );
  if (row) known.add(orgId);
  return Boolean(row);
}

/**
 * True when Harvous holds this church's list, copying it from Clerk first if it doesn't yet.
 *
 * A failed Clerk read throws and copies nothing: an outage must never become an empty staff list.
 * Before the tables exist this answers false, so the church simply stays on Clerk.
 */
export async function ensureOwnRoster(
  orgId: string,
  clerk: { members: () => Promise<ClerkOrgMember[]>; invites: () => Promise<ClerkOrgInvitation[]> },
): Promise<boolean> {
  try {
    if (await hasRoster(orgId)) return true;
  } catch (error) {
    if (!isPgUndefinedRelation(error, 'ChurchStaffRosters')) throw error;
    console.warn('[church-roster] CHURCH_ROSTER is on but create-church-staff.sql is not applied; using Clerk');
    return false;
  }

  const [members, invites] = await Promise.all([clerk.members(), clerk.invites()]);
  const now = new Date();
  await db.transaction(async (tx) => {
    // Two requests can arrive together; the second waits here and finds the work done.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`church-roster:${orgId}`}))`);
    const claimed = await tx
      .insert(ChurchStaffRosters)
      .values({ orgId, source: 'clerk', createdAt: now })
      .onConflictDoNothing()
      .returning({ orgId: ChurchStaffRosters.orgId });
    if (claimed.length === 0) return;
    if (members.length > 0) {
      await tx.insert(ChurchStaff).values(
        members.map((m) => ({ id: `chstf_${crypto.randomUUID()}`, orgId, userId: m.userId, role: m.role, createdAt: now })),
      );
    }
    const byEmail = new Map(invites.map((i) => [i.emailAddress.trim().toLowerCase(), i]));
    if (byEmail.size > 0) {
      await tx.insert(ChurchStaffInvites).values(
        [...byEmail].map(([email, invite]) => {
          const createdAt = invite.createdAt ? new Date(invite.createdAt) : now;
          return {
            id: `chinv_${crypto.randomUUID()}`, orgId, email, role: invite.role,
            createdAt, expiresAt: inviteExpiry(createdAt),
          };
        }),
      );
    }
    console.log('[church-roster] copied from Clerk', { orgId, staff: members.length, invites: byEmail.size });
  });
  known.add(orgId);
  return true;
}

/** Whether a church is already here, without copying it. */
export async function isOwnRoster(orgId: string): Promise<boolean> {
  try {
    return await hasRoster(orgId);
  } catch (error) {
    if (isPgUndefinedRelation(error, 'ChurchStaffRosters')) return false;
    throw error;
  }
}

/** A new church's list, with its first admin. There is no Clerk organization behind it. */
export async function createOwnRoster(input: { createdByUserId: string }): Promise<string> {
  const orgId = `org_${crypto.randomUUID().replaceAll('-', '')}`;
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(ChurchStaffRosters).values({ orgId, source: 'harvous', createdAt: now });
    await tx.insert(ChurchStaff).values({
      id: `chstf_${crypto.randomUUID()}`, orgId, userId: input.createdByUserId, role: CLERK_ORG_ADMIN_ROLE, createdAt: now,
    });
  });
  return orgId;
}

export async function deleteOwnRoster(orgId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(ChurchStaffInvites).where(eq(ChurchStaffInvites.orgId, orgId));
    await tx.delete(ChurchStaff).where(eq(ChurchStaff.orgId, orgId));
    await tx.delete(ChurchStaffRosters).where(eq(ChurchStaffRosters.orgId, orgId));
  });
  known.delete(orgId);
}

export async function listOwnMembers(orgId: string): Promise<ClerkOrgMember[]> {
  return db
    .select({ userId: ChurchStaff.userId, role: ChurchStaff.role })
    .from(ChurchStaff)
    .where(eq(ChurchStaff.orgId, orgId))
    .orderBy(ChurchStaff.createdAt, ChurchStaff.userId);
}

export async function setOwnMemberRole(orgId: string, userId: string, role: string): Promise<void> {
  await db
    .update(ChurchStaff)
    .set({ role, updatedAt: new Date() })
    .where(and(eq(ChurchStaff.orgId, orgId), eq(ChurchStaff.userId, userId)));
}

export async function removeOwnMember(orgId: string, userId: string): Promise<void> {
  await db.delete(ChurchStaff).where(and(eq(ChurchStaff.orgId, orgId), eq(ChurchStaff.userId, userId)));
}

const toInvitation = (row: typeof ChurchStaffInvites.$inferSelect): ClerkOrgInvitation => ({
  id: row.id,
  emailAddress: row.email,
  role: row.role,
  status: row.status,
  createdAt: row.createdAt.getTime(),
});

export async function listOwnInvites(orgId: string): Promise<ClerkOrgInvitation[]> {
  const rows = await db
    .select()
    .from(ChurchStaffInvites)
    .where(and(
      eq(ChurchStaffInvites.orgId, orgId),
      eq(ChurchStaffInvites.status, 'pending'),
      gt(ChurchStaffInvites.expiresAt, new Date()),
    ))
    .orderBy(ChurchStaffInvites.createdAt);
  return rows.map(toInvitation);
}

/**
 * Invite by email. The row is written first and taken back if the email can't be sent, so an
 * admin never sees "Invited" beside someone who was never told.
 */
export async function createOwnInvite(input: {
  orgId: string; emailAddress: string; inviterUserId: string; role?: string;
}): Promise<ClerkOrgInvitation> {
  const email = input.emailAddress.trim().toLowerCase();
  const now = new Date();
  const alreadyStaff = first(
    await db
      .select({ id: ChurchStaff.id })
      .from(ChurchStaff)
      .innerJoin(UserMetadata, eq(UserMetadata.userId, ChurchStaff.userId))
      .where(and(eq(ChurchStaff.orgId, input.orgId), sql`lower(${UserMetadata.email}) = ${email}`))
      .limit(1),
  );
  if (alreadyStaff) throw new ClerkOrgInviteError('That person is already on your team');

  // A lapsed invite still counts as pending to the unique index, so it goes before the new one.
  await db.delete(ChurchStaffInvites).where(and(
    eq(ChurchStaffInvites.orgId, input.orgId), eq(ChurchStaffInvites.email, email),
    eq(ChurchStaffInvites.status, 'pending'), lte(ChurchStaffInvites.expiresAt, now),
  ));

  const token = randomBytes(32).toString('base64url');
  let row: typeof ChurchStaffInvites.$inferSelect;
  try {
    row = first(
      await db
        .insert(ChurchStaffInvites)
        .values({
          id: `chinv_${crypto.randomUUID()}`, orgId: input.orgId, email,
          role: input.role ?? CLERK_ORG_MEMBER_ROLE, tokenHash: hashToken(token),
          invitedByUserId: input.inviterUserId, expiresAt: inviteExpiry(now), createdAt: now,
        })
        .returning(),
    )!;
  } catch (error) {
    if (isUniqueViolation(error, 'ChurchStaffInvites_org_email_pending_unique')) {
      throw new ClerkOrgInviteError('That person already has an invite waiting');
    }
    throw error;
  }

  const [church, inviter] = await Promise.all([
    db.select({ name: Churches.name }).from(Churches).where(eq(Churches.orgId, input.orgId)).limit(1),
    db.select({ firstName: UserMetadata.firstName }).from(UserMetadata).where(eq(UserMetadata.userId, input.inviterUserId)).limit(1),
  ]);
  const sent = await sendChurchStaffInviteEmail({
    to: email, token,
    churchName: first(church)?.name ?? 'your church',
    inviterFirstName: first(inviter)?.firstName ?? null,
  });
  if (!sent) {
    await db.delete(ChurchStaffInvites).where(eq(ChurchStaffInvites.id, row.id));
    throw new ClerkOrgInviteError('We couldn’t send that email. Check the address and try again.');
  }
  return toInvitation(row);
}

export async function revokeOwnInvite(orgId: string, invitationId: string): Promise<void> {
  await db
    .update(ChurchStaffInvites)
    .set({ status: 'revoked', updatedAt: new Date() })
    .where(and(
      eq(ChurchStaffInvites.orgId, orgId), eq(ChurchStaffInvites.id, invitationId),
      eq(ChurchStaffInvites.status, 'pending'),
    ));
}

/** The live invite an emailed token names, or null when it is unknown, used, cancelled or expired. */
export async function findOwnInviteByToken(token: string): Promise<typeof ChurchStaffInvites.$inferSelect | null> {
  if (!TOKEN_SHAPE.test(token)) return null;
  try {
    return first(
      await db.select().from(ChurchStaffInvites).where(and(
        eq(ChurchStaffInvites.tokenHash, hashToken(token)),
        eq(ChurchStaffInvites.status, 'pending'),
        gt(ChurchStaffInvites.expiresAt, new Date()),
      )).limit(1),
    ) ?? null;
  } catch (error) {
    if (isPgUndefinedRelation(error, 'ChurchStaffInvites')) return null;
    throw error;
  }
}

export type AcceptInviteResult = 'joined' | 'already-staff' | 'gone' | 'full';

/** Put someone on the team and use up their invite, together or not at all. */
export async function acceptOwnInvite(inviteId: string, userId: string): Promise<AcceptInviteResult> {
  const { result, orgId } = await db.transaction(async (tx) => {
    const invite = first(
      await tx.select().from(ChurchStaffInvites).where(eq(ChurchStaffInvites.id, inviteId)).limit(1).for('update'),
    );
    if (!invite || invite.status !== 'pending' || invite.expiresAt <= new Date()) {
      return { result: 'gone' as const, orgId: null };
    }
    // One church's acceptances take turns, so two people can't both take the last seat.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`church-roster:${invite.orgId}`}))`);
    const staff = await tx.select({ userId: ChurchStaff.userId }).from(ChurchStaff).where(eq(ChurchStaff.orgId, invite.orgId));
    const already = staff.some((s) => s.userId === userId);
    if (!already && staff.length >= CLERK_ORG_STAFF_CAP) return { result: 'full' as const, orgId: null };
    const now = new Date();
    if (!already) {
      await tx.insert(ChurchStaff).values({
        id: `chstf_${crypto.randomUUID()}`, orgId: invite.orgId, userId, role: invite.role, createdAt: now,
      });
    }
    await tx
      .update(ChurchStaffInvites)
      .set({ status: 'accepted', acceptedByUserId: userId, updatedAt: now })
      .where(eq(ChurchStaffInvites.id, invite.id));
    return { result: already ? ('already-staff' as const) : ('joined' as const), orgId: invite.orgId };
  });
  if (orgId) invalidateClerkOrgMemberships(orgId);
  return result;
}

/**
 * Someone accepted an invite Clerk emailed before this church was copied here. Clerk says who joined;
 * a waiting invite with the same address is what makes that count.
 */
export async function acceptOwnInviteFromClerk(orgId: string, userId: string, email: string): Promise<AcceptInviteResult> {
  const invite = first(
    await db.select({ id: ChurchStaffInvites.id }).from(ChurchStaffInvites).where(and(
      eq(ChurchStaffInvites.orgId, orgId), eq(ChurchStaffInvites.email, email.trim().toLowerCase()),
      eq(ChurchStaffInvites.status, 'pending'),
    )).limit(1),
  );
  return invite ? acceptOwnInvite(invite.id, userId) : 'gone';
}

/** Test hook. */
export function __resetOwnRosterCache(): void {
  known.clear();
}
