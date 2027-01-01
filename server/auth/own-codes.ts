/**
 * Codes emailed from Settings: to prove a new address, or to prove it is still you. Apart from
 * Better Auth's own codes, which belong to an address and know nothing of who asked. These belong
 * to a person too, so a code can only be used by the account it was sent for.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { db, and, eq, first, AuthVerifications } from '../db';
import { sendCodeEmail } from './sign-in-email';

const MINUTES = 10;
const TRIES = 3;
export type OwnCodePurpose = 'change-email' | 'confirm';

const nameOf = (userId: string, purpose: OwnCodePurpose, email: string) => `own:${purpose}:${userId}:${email}`;
const hash = (name: string, code: string) =>
  createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(`${name}:${code}`).digest('hex');

/** Replaces any earlier one. Throws when it can't be sent. */
export async function sendOwnCode(
  userId: string,
  purpose: OwnCodePurpose,
  email: string,
  appOrigin: string,
): Promise<void> {
  const name = nameOf(userId, purpose, email);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  await db.delete(AuthVerifications).where(eq(AuthVerifications.identifier, name));
  await db.insert(AuthVerifications).values({
    id: crypto.randomUUID(),
    identifier: name,
    value: `0:${hash(name, code)}`,
    expiresAt: new Date(now.getTime() + MINUTES * 60_000),
    createdAt: now,
    updatedAt: now,
  });
  await sendCodeEmail({ to: email, code, purpose, minutes: MINUTES, appOrigin });
}

/** Uses the code up when it is right. Three wrong tries use it up too. */
export async function takeOwnCode(
  userId: string,
  purpose: OwnCodePurpose,
  email: string,
  code: string,
): Promise<'ok' | 'wrong' | 'old'> {
  const name = nameOf(userId, purpose, email);
  const row = first(await db.select().from(AuthVerifications).where(eq(AuthVerifications.identifier, name)).limit(1));
  const [tries, expected] = row?.value.split(':') ?? [];
  if (!row || !expected || row.expiresAt <= new Date() || Number(tries) >= TRIES) return 'old';
  // Counted before it is compared, and only if nobody else has just counted: two guesses sent
  // together can't share a try.
  const counted = await db
    .update(AuthVerifications)
    .set({ value: `${Number(tries) + 1}:${expected}`, updatedAt: new Date() })
    .where(and(eq(AuthVerifications.id, row.id), eq(AuthVerifications.value, row.value)))
    .returning({ id: AuthVerifications.id });
  if (counted.length === 0) return 'wrong';
  if (!timingSafeEqual(Buffer.from(hash(name, code)), Buffer.from(expected)))
    return Number(tries) + 1 >= TRIES ? 'old' : 'wrong';
  await db.delete(AuthVerifications).where(eq(AuthVerifications.id, row.id));
  return 'ok';
}
