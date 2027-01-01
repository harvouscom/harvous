/**
 * Who someone is, from Harvous's own sign-in, for the parts of the server that used to ask Clerk.
 * Every caller asks Clerk as before when this answers null: the sign-in is off, or the person hasn't
 * been brought across yet.
 */
import { and, count, db, eq, first, isNull, AuthEmailAliases, AuthUsers } from '../db';
import { isBetterAuthEnabled } from './config';

export interface OwnPerson {
  name: string | null;
  /** Their main address, when it is proven. */
  email: string | null;
  /** Every proven address, lowercase, the main one first. */
  verifiedEmails: string[];
}

export async function ownPerson(userId: string): Promise<OwnPerson | null> {
  if (!isBetterAuthEnabled()) return null;
  const user = first(await db.select().from(AuthUsers).where(eq(AuthUsers.id, userId)).limit(1));
  if (!user) return null;
  // An address only reaches this table once it is proven. One its owner took off is no longer theirs.
  const others = await db
    .select({ email: AuthEmailAliases.email })
    .from(AuthEmailAliases)
    .where(and(eq(AuthEmailAliases.userId, userId), isNull(AuthEmailAliases.removedAt)));
  const email = user.emailVerified ? user.email.toLowerCase() : null;
  return {
    name: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || null,
    email,
    verifiedEmails: [...new Set([...(email ? [email] : []), ...others.map((other) => other.email)])],
  };
}

/** How many people have an account, given Clerk's count, or null for it once Clerk is closed. */
export async function countPeople(inClerk: number | null): Promise<number | null> {
  if (!isBetterAuthEnabled()) return inClerk;
  // Beside Clerk, only people who never had a Clerk account are missing from its count.
  const where = inClerk === null ? undefined : isNull(AuthUsers.importedFromClerkAt);
  const row = first(await db.select({ n: count() }).from(AuthUsers).where(where));
  return (inClerk ?? 0) + (row?.n ?? 0);
}
