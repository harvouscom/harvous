/** The notebooks one person has finished. Every read and write is that person's own rows. */
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { FinishedNotebooks } from '../db/schema';
import { db as defaultDb } from '../db/client';

type Db = Pick<typeof defaultDb, 'select' | 'insert' | 'delete'>;

/** More than anybody will finish by hand, and a bound on what one account can store. */
export const MOST_FINISHED = 2000;

export const finishedInput = z
  .object({ notebookId: z.string().trim().min(1).max(120), finishedAt: z.string().datetime().nullable() })
  .strict();

export async function listFinished(userId: string, db: Db = defaultDb): Promise<Record<string, string>> {
  const rows = await db
    .select({ id: FinishedNotebooks.notebookId, at: FinishedNotebooks.finishedAt })
    .from(FinishedNotebooks)
    .where(eq(FinishedNotebooks.userId, userId))
    .orderBy(desc(FinishedNotebooks.finishedAt))
    .limit(MOST_FINISHED);
  return Object.fromEntries(rows.map((row) => [row.id, new Date(row.at).toISOString()]));
}

export async function setFinished(userId: string, input: z.infer<typeof finishedInput>, db: Db = defaultDb): Promise<void> {
  const { notebookId, finishedAt } = input;
  if (!finishedAt) {
    await db.delete(FinishedNotebooks).where(and(eq(FinishedNotebooks.userId, userId), eq(FinishedNotebooks.notebookId, notebookId)));
    return;
  }
  const at = new Date(finishedAt);
  await db
    .insert(FinishedNotebooks)
    .values({ userId, notebookId, finishedAt: at })
    .onConflictDoUpdate({ target: [FinishedNotebooks.userId, FinishedNotebooks.notebookId], set: { finishedAt: at } });
}
