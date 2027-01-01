/**
 * Bringing a person across from Clerk, one at a time and only when they are needed.
 *
 * They keep the id their notes are filed under, so nothing they own has to move. This is the piece
 * that must never guess: a wrong answer here means someone opens Harvous and finds it empty. So
 * when Clerk can't be asked, it throws and the sign-in fails, rather than starting a new account
 * for an address that may already have one.
 */
import { db, eq, first, sql, AuthEmailAliases, AuthUsers, UserMetadata } from '../db';

type ClerkEmail = { id: string; email_address: string; verification?: { status?: string } | null };
export type ClerkPerson = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  image_url?: string | null;
  has_image?: boolean;
  created_at?: number | null;
  primary_email_address_id?: string | null;
  email_addresses?: ClerkEmail[];
};

export type AuthUser = typeof AuthUsers.$inferSelect;

const clean = (email: string) => email.trim().toLowerCase();

/** Their proven addresses, the main one first. An address nobody confirmed proves nothing. */
export function verifiedEmails(person: ClerkPerson): string[] {
  const verified = (person.email_addresses ?? []).filter((e) => e.verification?.status === 'verified');
  const primary = verified.filter((e) => e.id === person.primary_email_address_id);
  return [...new Set([...primary, ...verified].map((e) => clean(e.email_address)))];
}

async function askClerk<T>(path: string): Promise<T | null> {
  const key = process.env.CLERK_SECRET_KEY?.trim();
  // No key means Clerk is closed.
  if (!key) return null;
  const response = await fetch(`https://api.clerk.com/v1${path}`, { headers: { Authorization: `Bearer ${key}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Clerk people lookup failed: ${response.status}`);
  return (await response.json()) as T;
}

/** Everybody Clerk has, oldest first, so somebody who signs up meanwhile lands at the end. */
export async function allClerkPeople(pageSize = 500): Promise<ClerkPerson[]> {
  const people = new Map<string, ClerkPerson>();
  for (let offset = 0; ; offset += pageSize) {
    const page = await askClerk<ClerkPerson[]>(`/users?limit=${pageSize}&offset=${offset}&order_by=%2Bcreated_at`);
    // No key, or no answer: a short list here would mean people who are never told.
    if (!page) throw new Error('Clerk could not be asked for its people.');
    for (const person of page) people.set(person.id, person);
    if (page.length < pageSize) return [...people.values()];
  }
}

/**
 * Write a Clerk person into our tables. Safe to repeat: someone already here is left as they are,
 * apart from picking up addresses added in Clerk since.
 */
export async function importClerkPerson(person: ClerkPerson): Promise<AuthUser | null> {
  const [email, ...others] = verifiedEmails(person);
  if (!email) return null;
  const now = new Date();
  const firstName = person.first_name?.trim() || null;
  const lastName = person.last_name?.trim() || null;
  return db.transaction(async (tx) => {
    await tx
      .insert(AuthUsers)
      .values({
        id: person.id,
        name: [firstName, lastName].filter(Boolean).join(' '),
        firstName,
        lastName,
        email,
        emailVerified: true,
        image: person.has_image === false ? null : (person.image_url ?? null),
        importedFromClerkAt: now,
        createdAt: person.created_at ? new Date(person.created_at) : now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: AuthUsers.id });
    const user = first(await tx.select().from(AuthUsers).where(eq(AuthUsers.id, person.id)).limit(1))!;
    const aliases = [email, ...others].filter((address) => address !== user.email);
    if (aliases.length > 0) {
      await tx
        .insert(AuthEmailAliases)
        .values(aliases.map((address) => ({ email: address, userId: user.id, createdAt: now })))
        .onConflictDoNothing();
    }
    return user;
  });
}

export async function findAuthUserById(userId: string): Promise<AuthUser | null> {
  return first(await db.select().from(AuthUsers).where(eq(AuthUsers.id, userId)).limit(1)) ?? null;
}

/** The person behind a live Clerk session, brought across if they aren't here yet. */
export async function authUserForClerkId(userId: string): Promise<AuthUser | null> {
  const here = await findAuthUserById(userId);
  if (here) return here;
  const person = await askClerk<ClerkPerson>(`/users/${encodeURIComponent(userId)}`);
  return person ? importClerkPerson(person) : null;
}

/**
 * Whose address is this, when it isn't anyone's main address here? First the extra addresses, then
 * Clerk. Null means it is free, and only then may a new account start with it.
 */
export async function authUserIdForOtherEmail(rawEmail: string): Promise<string | null> {
  const email = clean(rawEmail);
  const alias = first(
    await db
      .select({ userId: AuthEmailAliases.userId, removedAt: AuthEmailAliases.removedAt })
      .from(AuthEmailAliases).where(eq(AuthEmailAliases.email, email)).limit(1),
  );
  // One its owner took off is free again, whatever Clerk still says about it.
  if (alias) return alias.removedAt ? null : alias.userId;
  if (!process.env.CLERK_SECRET_KEY?.trim()) {
    // Clerk is closed. If we still know this address, someone was missed when it was: stop here
    // rather than hand them an empty account.
    const missed = first(
      await db.select({ userId: UserMetadata.userId }).from(UserMetadata).where(sql`lower(${UserMetadata.email}) = ${email}`).limit(1),
    );
    if (missed) throw new Error('an existing member was never brought across from Clerk');
    return null;
  }
  const people = (await askClerk<ClerkPerson[]>(`/users?limit=10&email_address=${encodeURIComponent(email)}`)) ?? [];
  const person = people.find((p) => verifiedEmails(p).includes(email));
  return person ? ((await importClerkPerson(person))?.id ?? null) : null;
}
