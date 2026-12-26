/**
 * A Harvous admin's own records about a church, for /admin/churches: notes ("Called Pastor Lee
 * about Christmas Eve") and invoices for a church that pays by invoice. Admin-only; the church
 * never sees these. Both tables are additive (npm run church-pilot:schema), so every reader treats
 * a missing table as "none yet" and every writer answers with a clear code instead of a 500.
 */
import { db, desc, eq, inArray, sql, ChurchAdminNotes, ChurchInvoices } from '../db';
import { isPgUndefinedRelation } from './pg-undefined-relation';
import type { ChurchAttention } from './church-admin-health';

export type ChurchAdminNoteRow = typeof ChurchAdminNotes.$inferSelect;
export type ChurchInvoiceRow = typeof ChurchInvoices.$inferSelect;

export const NOTE_MAX_LENGTH = 2000;
/** A note clears a church's soft to-dos from "Needs you" for this long. */
export const NOTE_QUIETS_FOR_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Raised when the schema stage has not been applied yet; routes answer 503 with this code. */
export class RecordsNotReadyError extends Error {
  code = 'CHURCH_RECORDS_NOT_READY' as const;
  constructor() {
    super('Notes and invoices need a database update first (npm run church-pilot:schema:apply).');
  }
}

function missing(error: unknown): boolean {
  return isPgUndefinedRelation(error, 'ChurchAdminNotes') || isPgUndefinedRelation(error, 'ChurchInvoices');
}

// ─── Pure ────────────────────────────────────────────────────────────────────

/** Reasons about the plan stay on the to-do list whatever was noted; the rest are "go and look". */
const HARD_ATTENTION: ReadonlySet<ChurchAttention> = new Set(['lapsed', 'pilot_ending']);

/**
 * Pure: the reasons a church belongs on "Needs you" today. A note written in the last
 * NOTE_QUIETS_FOR_DAYS days means someone already looked, so only the plan reasons remain.
 */
export function needsYouReasons(
  attention: readonly ChurchAttention[],
  lastNoteAt: Date | string | null,
  now: Date = new Date(),
): ChurchAttention[] {
  if (!lastNoteAt) return [...attention];
  const at = new Date(lastNoteAt).getTime();
  if (Number.isNaN(at) || now.getTime() - at > NOTE_QUIETS_FOR_DAYS * DAY_MS) return [...attention];
  return attention.filter((reason) => HARD_ATTENTION.has(reason));
}

export type NoteInput = { ok: true; body: string } | { ok: false; error: string };

export function cleanNoteInput(body: unknown): NoteInput {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return { ok: false, error: 'Write something first.' };
  if (text.length > NOTE_MAX_LENGTH) return { ok: false, error: `Keep a note under ${NOTE_MAX_LENGTH} characters.` };
  return { ok: true, body: text };
}

export type InvoiceInput =
  | {
      ok: true;
      value: { amountCents: number; reference: string | null; sentAt: Date; paidAt: Date | null; coversUntil: Date | null };
    }
  | { ok: false; error: string };

function parseDay(value: unknown): Date | null | 'bad' {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return 'bad';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? 'bad' : date;
}

/** Pure: an invoice as the admin's dialog sends it. Amount in dollars or cents; dates as YYYY-MM-DD. */
export function cleanInvoiceInput(body: Record<string, unknown>, now: Date = new Date()): InvoiceInput {
  const cents =
    typeof body.amountCents === 'number'
      ? Math.round(body.amountCents)
      : typeof body.amount === 'string' || typeof body.amount === 'number'
        ? Math.round(Number(String(body.amount).replace(/[$,\s]/g, '')) * 100)
        : NaN;
  if (!Number.isFinite(cents) || cents <= 0 || cents > 100_000_000) {
    return { ok: false, error: 'Enter an amount, like 480.' };
  }
  const reference = typeof body.reference === 'string' ? body.reference.trim().slice(0, 120) || null : null;
  const sentAt = parseDay(body.sentAt);
  const paidAt = parseDay(body.paidAt);
  const coversUntil = parseDay(body.coversUntil);
  if (sentAt === 'bad' || paidAt === 'bad' || coversUntil === 'bad') return { ok: false, error: 'One of the dates is not a date.' };
  return { ok: true, value: { amountCents: cents, reference, sentAt: sentAt ?? now, paidAt, coversUntil } };
}

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function listChurchNotes(churchId: string): Promise<ChurchAdminNoteRow[]> {
  try {
    return await db
      .select()
      .from(ChurchAdminNotes)
      .where(eq(ChurchAdminNotes.churchId, churchId))
      .orderBy(desc(ChurchAdminNotes.createdAt))
      .limit(200);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

export async function listChurchInvoices(churchId: string): Promise<ChurchInvoiceRow[]> {
  try {
    return await db
      .select()
      .from(ChurchInvoices)
      .where(eq(ChurchInvoices.churchId, churchId))
      .orderBy(desc(ChurchInvoices.sentAt))
      .limit(200);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

/** Newest note per church, for the front page's "Needs you". */
export async function lastNoteAtByChurch(churchIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (churchIds.length === 0) return out;
  try {
    const rows = await db
      .select({ churchId: ChurchAdminNotes.churchId, at: sql<string | null>`max(${ChurchAdminNotes.createdAt})` })
      .from(ChurchAdminNotes)
      .where(inArray(ChurchAdminNotes.churchId, churchIds))
      .groupBy(ChurchAdminNotes.churchId);
    for (const row of rows) if (row.at) out.set(row.churchId, new Date(row.at).toISOString());
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return out;
}

// ─── Writes ──────────────────────────────────────────────────────────────────

export async function addChurchNote(input: { churchId: string; body: string; userId: string; now?: Date }) {
  try {
    const [row] = await db
      .insert(ChurchAdminNotes)
      .values({
        id: `cnote_${crypto.randomUUID()}`,
        churchId: input.churchId,
        body: input.body,
        createdByUserId: input.userId,
        createdAt: input.now ?? new Date(),
      })
      .returning();
    return row;
  } catch (error) {
    if (missing(error)) throw new RecordsNotReadyError();
    throw error;
  }
}

export async function addChurchInvoice(input: {
  churchId: string;
  userId: string;
  value: Extract<InvoiceInput, { ok: true }>['value'];
  now?: Date;
}) {
  const now = input.now ?? new Date();
  try {
    const [row] = await db
      .insert(ChurchInvoices)
      .values({
        id: `cinv_${crypto.randomUUID()}`,
        churchId: input.churchId,
        ...input.value,
        createdByUserId: input.userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return row;
  } catch (error) {
    if (missing(error)) throw new RecordsNotReadyError();
    throw error;
  }
}

/** Set or clear the paid date on one of a church's invoices. Null when it is not that church's. */
export async function setChurchInvoicePaid(input: { churchId: string; invoiceId: string; paidAt: Date | null; now?: Date }) {
  try {
    const [row] = await db
      .update(ChurchInvoices)
      .set({ paidAt: input.paidAt, updatedAt: input.now ?? new Date() })
      .where(sql`${ChurchInvoices.id} = ${input.invoiceId} AND ${ChurchInvoices.churchId} = ${input.churchId}`)
      .returning();
    return row ?? null;
  } catch (error) {
    if (missing(error)) throw new RecordsNotReadyError();
    throw error;
  }
}
