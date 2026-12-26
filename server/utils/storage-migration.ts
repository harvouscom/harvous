/**
 * The one-time half of the move to Cloudflare R2: copy what Supabase Storage holds, then update
 * the image addresses saved inside notes (docs/STORAGE_R2_MIGRATION.md).
 *
 * Both steps can be run again at any time and only ever do what is left to do. Neither deletes
 * anything from Supabase, which stays the way back until the project is closed.
 */

import { sql } from 'drizzle-orm';
import { LEGACY_NOTE_ATTACHMENT_PREFIX, NOTE_ATTACHMENT_PREFIX } from '@/utils/note-attachment-url';
import { db } from '../db/client';
import {
  listSupabaseObjects,
  r2BucketName,
  STORAGE_BUCKETS,
  supabaseStorage,
  type StorageBucket,
} from './object-storage';
import { r2List, r2Put } from './r2-client';

/** Per bucket per run, so one request stays a few minutes long. The workflow runs until done. */
const COPY_LIMIT = 500;
const COPY_CONCURRENCY = 6;

export interface BucketCopyReport {
  bucket: StorageBucket;
  inSupabase: number;
  alreadyInR2: number;
  copied: number;
  failed: number;
  remaining: number;
}

async function copyObject(bucket: StorageBucket, object: { key: string; size: number; contentType: string }) {
  const storage = supabaseStorage();
  if (!storage) throw new Error('Supabase storage is not configured');
  const { data, error } = await storage.from(bucket).download(object.key);
  if (error || !data) throw new Error(`download failed: ${error?.message ?? 'no data'}`);
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length !== object.size) throw new Error(`download was ${bytes.length} bytes, expected ${object.size}`);
  await r2Put(r2BucketName(bucket), object.key, bytes, { contentType: object.contentType, overwrite: false });
}

export async function copyStorageToR2({
  apply,
  limit = COPY_LIMIT,
}: {
  apply: boolean;
  limit?: number;
}): Promise<BucketCopyReport[]> {
  const reports: BucketCopyReport[] = [];

  for (const bucket of STORAGE_BUCKETS) {
    const source = await listSupabaseObjects(bucket);
    const stored = new Map((await r2List(r2BucketName(bucket))).map((object) => [object.key, object.size]));

    /*
     * Presence, not size. A backup rerun after the switch is newer in R2 than in Supabase, and
     * copying over it would put the older one back (r2Put refuses that too). A short upload cannot be mistaken for a
     * finished one: r2Put checks the checksum, and R2 never lists a partial object.
     */
    const missing = source.filter((object) => !stored.has(object.key));
    const batch = apply ? missing.slice(0, limit) : [];
    let copied = 0;

    for (let i = 0; i < batch.length; i += COPY_CONCURRENCY) {
      const results = await Promise.allSettled(
        batch.slice(i, i + COPY_CONCURRENCY).map((object) => copyObject(bucket, object)),
      );
      for (const result of results) {
        if (result.status === 'fulfilled') copied += 1;
        else console.error(`[storage-migration] ${bucket}:`, result.reason);
      }
    }

    reports.push({
      bucket,
      inSupabase: source.length,
      alreadyInR2: source.length - missing.length,
      copied,
      failed: batch.length - copied,
      remaining: missing.length - copied,
    });
  }

  return reports;
}

export interface ColumnRewriteReport {
  table: string;
  column: string;
  rows: number;
}

/**
 * Point saved content at the new image address, everywhere it is stored.
 *
 * Every text column in the database, not a list of the ones known to hold note HTML: notes are
 * copied into versions, templates, shared listings and study plans, and a list would be one
 * feature out of date. An image missed here breaks for good when Supabase closes.
 *
 * `updatedAt` is left alone. It orders everyone's notes and drives sync, and nobody edited
 * anything. Note versions keep their numbers for the same reason, so a device holding the old
 * copy can still save without a conflict. If it does save the old address back, running this
 * again fixes it.
 */
export async function rewriteStoredAttachmentUrls({ apply }: { apply: boolean }): Promise<ColumnRewriteReport[]> {
  const columns = (await db.execute(sql`
    select c.table_name as "table", c.column_name as "column", c.data_type as "type"
    from information_schema.columns c
    join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
      and c.is_generated = 'NEVER'
      and c.data_type in ('text', 'character varying', 'json', 'jsonb')
    order by 1, 2
  `)) as unknown as Array<{ table: string; column: string; type: string }>;

  const reports: ColumnRewriteReport[] = [];
  for (const { table, column, type } of columns) {
    const tableId = sql.identifier(table);
    const columnId = sql.identifier(column);
    const matches = sql`strpos(${columnId}::text, ${LEGACY_NOTE_ATTACHMENT_PREFIX}) > 0`;

    const [found] = (await db.execute(
      sql`select count(*)::int as "rows" from ${tableId} where ${matches}`,
    )) as unknown as Array<{ rows: number }>;
    if (!found.rows) continue;

    if (apply) {
      await db.execute(sql`
        update ${tableId}
        set ${columnId} = replace(${columnId}::text, ${LEGACY_NOTE_ATTACHMENT_PREFIX}, ${NOTE_ATTACHMENT_PREFIX})::${sql.raw(type)}
        where ${matches}
      `);
    }
    reports.push({ table, column, rows: found.rows });
  }
  return reports;
}
