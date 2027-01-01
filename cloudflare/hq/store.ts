import type { SlackMessage } from './types';

/**
 * What HQ remembers, in its room's own SQLite: each email in or out and where it sits in Slack,
 * each person's email thread and whose move it is, and each ticket, church request and map edit
 * with the post it has. The apps stay the record for everything but the mail.
 */

export interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): { toArray(): any[] };
}

export interface EmailRow {
  id: number;
  direction: 'in' | 'out';
  mailbox: string;
  message_id: string | null;
  from_email: string;
  from_name: string;
  reply_to: string | null;
  to: string[];
  cc: string[];
  subject: string;
  refs: string[];
  body: string;
  thread_ts: string;
  sent_by: string | null;
  created_at: number;
}

export type ThreadStatus = 'open' | 'waiting' | 'done';

export interface ThreadRow {
  id: number;
  mailbox: string;
  person_email: string;
  person_name: string;
  subject: string;
  status: ThreadStatus;
  status_by: string | null;
  channel: string;
  ts: string;
  post: SlackMessage;
  last_at: number;
}

export type ItemKind = 'ticket' | 'church' | 'map_church' | 'map_edit' | 'map_moved' | 'map_change';

export interface ItemRow {
  key: string;
  kind: ItemKind;
  ref: string;
  open: boolean;
  data: any;
  /** What happened to it here ("Approved by Derek"); the apps say the rest. */
  note: string | null;
  channel: string | null;
  ts: string | null;
  /** What the post last showed, so an unchanged one isn't redrawn. */
  shown: string | null;
  first_seen: number;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS emails (id INTEGER PRIMARY KEY AUTOINCREMENT, direction TEXT NOT NULL, mailbox TEXT NOT NULL, message_id TEXT,
    from_email TEXT NOT NULL, from_name TEXT NOT NULL, reply_to TEXT, to_json TEXT NOT NULL, cc_json TEXT NOT NULL, subject TEXT NOT NULL,
    refs_json TEXT NOT NULL, body TEXT NOT NULL, thread_ts TEXT NOT NULL, sent_by TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS emails_message ON emails(message_id)`,
  `CREATE INDEX IF NOT EXISTS emails_thread ON emails(thread_ts, id)`,
  `CREATE TABLE IF NOT EXISTS threads (id INTEGER PRIMARY KEY AUTOINCREMENT, mailbox TEXT NOT NULL, person_email TEXT NOT NULL, person_name TEXT NOT NULL,
    subject TEXT NOT NULL, status TEXT NOT NULL, status_by TEXT, channel TEXT NOT NULL, ts TEXT NOT NULL UNIQUE, post_json TEXT NOT NULL, last_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS threads_person ON threads(mailbox, person_email, last_at)`,
  `CREATE TABLE IF NOT EXISTS items (key TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, open INTEGER NOT NULL, data_json TEXT NOT NULL,
    note TEXT, channel TEXT, ts TEXT, shown TEXT, first_seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS items_open ON items(kind, open, first_seen, key)`,
  `CREATE INDEX IF NOT EXISTS items_ts ON items(ts)`,
  `CREATE TABLE IF NOT EXISTS once (key TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

const email = (r: any): EmailRow => ({ ...r, to: JSON.parse(r.to_json), cc: JSON.parse(r.cc_json), refs: JSON.parse(r.refs_json) });
const thread = (r: any): ThreadRow => ({ ...r, post: JSON.parse(r.post_json) });
const item = (r: any): ItemRow => ({ ...r, open: r.open === 1, data: JSON.parse(r.data_json) });

export class Store {
  constructor(private readonly sql: SqlStorage) {
    for (const statement of SCHEMA) sql.exec(statement);
  }

  private all(query: string, ...bind: unknown[]): any[] {
    return this.sql.exec(query, ...bind).toArray();
  }

  /** True the first time a key is seen: Slack and mail servers both send things twice. */
  once(key: string, now = Date.now()): boolean {
    return this.all('INSERT INTO once(key, at) VALUES(?, ?) ON CONFLICT(key) DO NOTHING RETURNING key', key, now).length > 0;
  }
  forget(key: string): void {
    this.sql.exec('DELETE FROM once WHERE key = ?', key);
  }
  tidy(now: number): void {
    this.sql.exec('DELETE FROM once WHERE at < ?', now - 7 * 86_400_000);
    this.sql.exec(`DELETE FROM meta WHERE key LIKE 'form:%' AND json_extract(value, '$.at') < ?`, now - 86_400_000);
  }

  get(key: string): string | null {
    return this.all('SELECT value FROM meta WHERE key = ?', key)[0]?.value ?? null;
  }
  set(key: string, value: string): void {
    this.sql.exec('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }

  /** What a form somebody has open was made from, kept for a day. */
  setForm(view: string, data: unknown, now = Date.now()): void {
    this.set(`form:${view}`, JSON.stringify({ at: now, data }));
  }
  form(view: string): any {
    return JSON.parse(this.get(`form:${view}`) ?? 'null')?.data ?? null;
  }

  // ── Mail ──

  addEmail(e: Omit<EmailRow, 'id' | 'created_at'>, now = Date.now()): void {
    this.sql.exec(
      `INSERT INTO emails(direction, mailbox, message_id, from_email, from_name, reply_to, to_json, cc_json, subject, refs_json, body, thread_ts, sent_by, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      e.direction, e.mailbox, e.message_id, e.from_email, e.from_name, e.reply_to, JSON.stringify(e.to), JSON.stringify(e.cc),
      e.subject, JSON.stringify(e.refs), e.body, e.thread_ts, e.sent_by, now,
    );
  }
  /** The newest email whose Message-ID is one of these. */
  emailByMessageIds(ids: string[]): EmailRow | null {
    if (!ids.length) return null;
    // A long thread names dozens; the newest are at the end, and SQLite here takes 100 bindings.
    const last = ids.slice(-50);
    const row = this.all(`SELECT * FROM emails WHERE message_id IN (${last.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`, ...last)[0];
    return row ? email(row) : null;
  }
  lastInThread(ts: string, direction?: 'in' | 'out'): EmailRow | null {
    const row = direction
      ? this.all('SELECT * FROM emails WHERE thread_ts = ? AND direction = ? ORDER BY id DESC LIMIT 1', ts, direction)[0]
      : this.all('SELECT * FROM emails WHERE thread_ts = ? ORDER BY id DESC LIMIT 1', ts)[0];
    return row ? email(row) : null;
  }
  countInThread(ts: string): number {
    return this.all('SELECT COUNT(*) AS n FROM emails WHERE thread_ts = ?', ts)[0].n;
  }
  /** The last thing we wrote to somebody from this mailbox, for an answer whose mail app dropped the references. */
  lastSentTo(mailbox: string, person: string): EmailRow | null {
    const row = this.all(
      `SELECT * FROM emails WHERE direction = 'out' AND mailbox = ? AND EXISTS (SELECT 1 FROM json_each(to_json) WHERE value = ?) ORDER BY id DESC LIMIT 1`,
      mailbox, person,
    )[0];
    return row ? email(row) : null;
  }

  addThread(t: Omit<ThreadRow, 'id' | 'status_by'>): ThreadRow {
    const row = this.all(
      `INSERT INTO threads(mailbox, person_email, person_name, subject, status, channel, ts, post_json, last_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      t.mailbox, t.person_email, t.person_name, t.subject, t.status, t.channel, t.ts, JSON.stringify(t.post), t.last_at,
    )[0];
    return thread(row);
  }
  threadAt(ts: string): ThreadRow | null {
    const row = this.all('SELECT * FROM threads WHERE ts = ?', ts)[0];
    return row ? thread(row) : null;
  }
  thread(id: number): ThreadRow | null {
    const row = this.all('SELECT * FROM threads WHERE id = ?', id)[0];
    return row ? thread(row) : null;
  }
  /** This person's thread with one address, when it isn't done. */
  openThread(mailbox: string, person: string): ThreadRow | null {
    const row = this.all(
      `SELECT * FROM threads WHERE mailbox = ? AND person_email = ? AND status != 'done' ORDER BY last_at DESC, id DESC LIMIT 1`, mailbox, person,
    )[0];
    return row ? thread(row) : null;
  }
  setThread(id: number, status: ThreadStatus, by: string | null, now?: number): ThreadRow {
    this.sql.exec('UPDATE threads SET status = ?, status_by = ?, last_at = COALESCE(?, last_at) WHERE id = ?', status, by, now ?? null, id);
    return this.thread(id)!;
  }
  threadsNotDone(limit = 20): ThreadRow[] {
    return this.all(`SELECT * FROM threads WHERE status != 'done' ORDER BY status = 'open' DESC, last_at LIMIT ?`, limit).map(thread);
  }
  threadsOpenSince(before: number, channel: string): number {
    return this.all(`SELECT COUNT(*) AS n FROM threads WHERE status = 'open' AND last_at < ? AND channel = ?`, before, channel)[0].n;
  }

  // ── Tickets, church requests, map edits ──

  item(key: string): ItemRow | null {
    const row = this.all('SELECT * FROM items WHERE key = ?', key)[0];
    return row ? item(row) : null;
  }
  itemAt(ts: string): ItemRow | null {
    const row = this.all('SELECT * FROM items WHERE ts = ?', ts)[0];
    return row ? item(row) : null;
  }
  /** Keeps what the app says now. An item that comes back after being closed is open again, without its old note. */
  putItem(key: string, kind: ItemKind, ref: string, data: unknown, now: number): ItemRow {
    const row = this.all(
      `INSERT INTO items(key, kind, ref, open, data_json, first_seen) VALUES(?, ?, ?, 1, ?, ?)
       ON CONFLICT(key) DO UPDATE SET data_json = excluded.data_json, note = CASE WHEN open = 1 THEN note ELSE NULL END, open = 1 RETURNING *`,
      key, kind, ref, JSON.stringify(data), now,
    )[0];
    return item(row);
  }
  setItem(key: string, change: { open?: boolean; note?: string | null; data?: unknown }): ItemRow {
    const was = this.item(key)!;
    this.sql.exec(
      'UPDATE items SET open = ?, note = ?, data_json = ? WHERE key = ?',
      (change.open ?? was.open) ? 1 : 0, change.note === undefined ? was.note : change.note, JSON.stringify(change.data ?? was.data), key,
    );
    return this.item(key)!;
  }
  setPost(key: string, channel: string | null, ts: string | null, shown: string | null): void {
    this.sql.exec('UPDATE items SET channel = ?, ts = ?, shown = ? WHERE key = ?', channel, ts, shown, key);
  }
  openItems(kinds: ItemKind[], limit = 500): ItemRow[] {
    return this.all(
      `SELECT * FROM items WHERE open = 1 AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY first_seen, key LIMIT ?`, ...kinds, limit,
    ).map(item);
  }
  countOpen(kinds: ItemKind[], before = Number.MAX_SAFE_INTEGER): number {
    return this.all(`SELECT COUNT(*) AS n FROM items WHERE open = 1 AND first_seen < ? AND kind IN (${kinds.map(() => '?').join(',')})`, before, ...kinds)[0].n;
  }
  /** The next open one after this one, in the order they arrived, starting over at the end. */
  nextOpen(kinds: ItemKind[], after?: string): ItemRow | null {
    const list = kinds.map(() => '?').join(',');
    const from = after ? this.item(after) : null;
    const row =
      (from &&
        this.all(
          `SELECT * FROM items WHERE open = 1 AND kind IN (${list}) AND (first_seen > ? OR (first_seen = ? AND key > ?)) ORDER BY first_seen, key LIMIT 1`,
          ...kinds, from.first_seen, from.first_seen, from.key,
        )[0]) ||
      this.all(`SELECT * FROM items WHERE open = 1 AND kind IN (${list}) ORDER BY first_seen, key LIMIT 1`, ...kinds)[0];
    return row ? item(row) : null;
  }

  /** Tickets, requests, map edits and email threads that mention something. */
  find(text: string): { items: ItemRow[]; threads: ThreadRow[] } {
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    return {
      items: this.all(`SELECT * FROM items WHERE data_json LIKE ? ESCAPE '\\' ORDER BY open DESC, first_seen DESC LIMIT 8`, like).map(item),
      threads: this.all(
        `SELECT * FROM threads WHERE person_email LIKE ?1 ESCAPE '\\' OR person_name LIKE ?1 ESCAPE '\\' OR subject LIKE ?1 ESCAPE '\\'
           OR ts IN (SELECT thread_ts FROM emails WHERE body LIKE ?1 ESCAPE '\\') ORDER BY last_at DESC LIMIT 8`, like,
      ).map(thread),
    };
  }
}
