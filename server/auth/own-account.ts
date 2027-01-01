/** Changes to an account that Harvous's own sign-in holds, where Clerk used to be told instead. */
import { db, and, eq, first, isNotNull, isNull, AuthEmailAliases, AuthUsers } from '../db';
import { personJoinedOrChanged } from '../utils/email-contacts';
import { invalidateUserCache } from '../utils/user-cache';
import { authUserIdForOtherEmail, type AuthUser } from './clerk-people';

/** The email list and the cached profile both keep their own copy. */
async function tellTheRest(user: AuthUser): Promise<void> {
  const { id: userId, email, firstName, lastName, emailVerified } = user;
  await personJoinedOrChanged({ userId, email, firstName, lastName, emailVerified }).catch((error) => {
    console.error('[auth] email list update failed', error instanceof Error ? error.message : error);
  });
  await invalidateUserCache(userId).catch(() => {});
}

export async function renameOwnAccount(userId: string, firstName: string, lastName: string): Promise<void> {
  const user = first(
    await db
      .update(AuthUsers)
      .set({ firstName, lastName, name: `${firstName} ${lastName}`.trim(), updatedAt: new Date() })
      .where(eq(AuthUsers.id, userId))
      .returning(),
  );
  if (!user) throw new Error('no own account to rename');
  await tellTheRest(user);
}

const mine = (userId: string) => and(eq(AuthEmailAliases.userId, userId), isNull(AuthEmailAliases.removedAt));

/** Their other addresses, oldest first. */
export async function otherEmails(userId: string): Promise<string[]> {
  const rows = await db.select().from(AuthEmailAliases).where(mine(userId)).orderBy(AuthEmailAliases.createdAt);
  return rows.map((row) => row.email);
}

/** For an address they have just proved is theirs. False when it belongs to another account. */
export async function addEmail(userId: string, email: string): Promise<boolean> {
  // Asks Clerk too, and brings across whoever it belongs to there.
  const owner = first(await db.select({ id: AuthUsers.id }).from(AuthUsers).where(eq(AuthUsers.email, email)).limit(1))?.id
    ?? (await authUserIdForOtherEmail(email));
  if (owner) return owner === userId;
  const row = { userId, createdAt: new Date(), removedAt: null };
  const kept = await db
    .insert(AuthEmailAliases)
    .values({ email, ...row })
    // Only over one that was taken off. Anything else there appeared since we looked.
    .onConflictDoUpdate({ target: AuthEmailAliases.email, set: row, setWhere: isNotNull(AuthEmailAliases.removedAt) })
    .returning();
  return kept.length > 0;
}

/** Swaps it with the main one, which stays on the account. False when it isn't theirs. */
export async function makeMainEmail(userId: string, email: string): Promise<boolean> {
  const user = await db.transaction(async (tx) => {
    const was = first(await tx.select().from(AuthUsers).where(eq(AuthUsers.id, userId)).for('update').limit(1));
    const taken = await tx.delete(AuthEmailAliases).where(and(mine(userId), eq(AuthEmailAliases.email, email))).returning();
    if (!was || taken.length === 0) return null;
    const now = new Date();
    const old = { userId, createdAt: now, removedAt: null };
    await tx
      .insert(AuthEmailAliases)
      .values({ email: was.email, ...old })
      .onConflictDoUpdate({ target: AuthEmailAliases.email, set: old });
    return first(await tx.update(AuthUsers).set({ email, updatedAt: now }).where(eq(AuthUsers.id, userId)).returning());
  });
  if (!user) return false;
  await tellTheRest(user);
  return true;
}

/** Never the main one: that is always what codes are sent to. */
export async function removeEmail(userId: string, email: string): Promise<boolean> {
  const gone = await db
    .update(AuthEmailAliases)
    .set({ removedAt: new Date() })
    .where(and(mine(userId), eq(AuthEmailAliases.email, email)))
    .returning();
  return gone.length > 0;
}
