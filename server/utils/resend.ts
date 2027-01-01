/**
 * Resend, which delivers the mailings. It holds only the people a mailing has gone to: their
 * address, and the words that mailing's merge tags needed. Ours is the list
 * (server/utils/email-contacts.ts).
 *
 * Set on Fly: RESEND_API_KEY. Keep open and click tracking off in Resend: we count totals
 * ourselves, with no names. There is no webhook: the free plan allows one, and another product in
 * the same Resend account has it. So we ask who stopped (everybodyStopped, stoppedBy) every hour.
 * API: https://resend.com/docs/api-reference (read 2027-01-01).
 */
export type Broadcast = { id: string; status: string; sent_at: string | null };
type Json = Record<string, unknown>;

export const resendKey = () => process.env.RESEND_API_KEY?.trim() || null;
/** On its own subdomain, so a mailing can't hurt how sign-in codes from harvous.com arrive. */
export const resendFrom = () => process.env.RESEND_FROM?.trim() || 'hello@news.harvous.com';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export class ResendError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T = Json>(method: string, path: string, body?: Json | FormData): Promise<T> {
  const key = resendKey();
  if (!key) throw new ResendError(0, 'Resend isn’t set up yet.');
  for (let attempt = 1; ; attempt++) {
    const form = body instanceof FormData;
    const res = await fetch(`https://api.resend.com${path}`, {
      method,
      // Resend refuses a request with no User-Agent.
      headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'harvous/1.0', ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? body : body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const answer = (await res.json().catch(() => ({}))) as T & { message?: string };
    if (res.ok) return answer;
    // Refused for going too fast, so nothing was done and it is safe to ask again.
    if (res.status === 429 && attempt < 4) await wait(attempt * 1000);
    else throw new ResendError(res.status, answer.message ?? `Resend answered ${res.status}`);
  }
}

/** Gone already is as good as done. */
const gone = (error: unknown) => {
  if (!(error instanceof ResendError && error.status === 404)) throw error;
};
const at = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;

/** Makes sure the contact properties a mailing fills in exist: Resend drops a value it has no property for. */
export async function ensureProperties(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const { data } = await call<{ data?: Array<{ key: string }> }>('GET', '/contact-properties?limit=100');
  const have = new Set((data ?? []).map((p) => p.key));
  for (const key of keys) if (!have.has(key)) await call('POST', '/contact-properties', { key, type: 'string' });
}

export const createSegment = async (name: string) => (await call<{ id: string }>('POST', '/segments', { name })).id;
/** Takes the group away. The people in it stay, and so does who unsubscribed. */
export const deleteSegment = (id: string) => call('DELETE', at('/segments', id)).catch(gone);

const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
export const importCsv = (keys: string[], people: Array<{ email: string; values: string[] }>) =>
  [['email', ...keys], ...people.map((p) => [p.email, ...p.values])].map((row) => row.map(cell).join(',')).join('\r\n');

/**
 * Hands over the people for one mailing, and waits until they're in. Says how many made it.
 * `unsubscribed` is left out on purpose: somebody who pressed Unsubscribe stays unsubscribed there
 * even if word of it never reached us.
 */
export async function importPeople(segment: string, keys: string[], people: Array<{ email: string; values: string[] }>, pause = 3000): Promise<number> {
  const form = new FormData();
  form.append('file', new Blob([importCsv(keys, people)], { type: 'text/csv' }), 'people.csv');
  form.append('column_map', JSON.stringify({ email: 'email', properties: Object.fromEntries(keys.map((key) => [key, { column: key, type: 'string' }])) }));
  form.append('on_conflict', 'upsert');
  form.append('segments', JSON.stringify([{ id: segment }]));
  const { id } = await call<{ id: string }>('POST', '/contacts/imports', form);
  for (let tries = 0; tries < 200; tries++) {
    const now = await call<{ status: string; counts?: { created?: number; updated?: number } }>('GET', at('/contacts/imports', id));
    if (now.status === 'completed') return (now.counts?.created ?? 0) + (now.counts?.updated ?? 0);
    if (/fail|cancel/.test(now.status)) throw new ResendError(0, 'Resend couldn’t take the list of people.');
    await wait(pause);
  }
  throw new ResendError(0, 'Resend took too long with the list of people.');
}

export const createBroadcast = async (mail: { segment: string; name: string; from: string; replyTo: string; subject: string; html: string; text: string }) =>
  (
    await call<{ id: string }>('POST', '/broadcasts', {
      segment_id: mail.segment, name: mail.name, from: mail.from, reply_to: mail.replyTo, subject: mail.subject, html: mail.html, text: mail.text,
    })
  ).id;
export const scheduleBroadcast = (id: string, when: Date) => call('POST', `${at('/broadcasts', id)}/send`, { scheduled_at: when.toISOString() });
export const readBroadcast = (id: string) => call<Broadcast>('GET', at('/broadcasts', id));
/** Scheduled goes back to a draft there. One already on its way stops where it is. */
export const cancelBroadcast = (id: string) => call('POST', `${at('/broadcasts', id)}/cancel`);
export const deleteBroadcast = (id: string) => call('DELETE', at('/broadcasts', id)).catch(gone);

/** Somebody deleted their account or changed their address. */
export const forgetAtResend = async (email: string): Promise<void> => void (resendKey() && (await call('DELETE', at('/contacts', email)).catch(gone)));
/** Somebody who had stopped asked for the emails again, and proved the address is theirs. */
export const welcomeBackAtResend = async (email: string): Promise<void> => void (resendKey() && (await call('PATCH', at('/contacts', email), { unsubscribed: false }).catch(gone)));

/** Every page of a list there. */
async function all<T extends { id: string }>(path: string): Promise<T[]> {
  const found: T[] = [];
  for (let after = ''; ; ) {
    const page = await call<{ data: T[]; has_more?: boolean }>('GET', `${path}${path.includes('?') ? '&' : '?'}limit=100${after}`);
    found.push(...page.data);
    if (!page.has_more || !page.data.length) return found;
    after = `&after=${encodeURIComponent(page.data[page.data.length - 1].id)}`;
  }
}
/** Everybody who has pressed Unsubscribe, in any mailing. */
export const everybodyStopped = async () => (await all<{ id: string; email: string; unsubscribed: boolean }>('/contacts')).filter((c) => c.unsubscribed).map((c) => c.email);
/** Who one mailing couldn't reach, or who called it spam. A full inbox isn't a dead address, so only the permanent kind of bounce counts. */
export const stoppedBy = async (broadcast: string, how: 'bounced&bounce_type=permanent' | 'suppressed' | 'complained') =>
  // A mailing deleted over there has nothing more to say.
  ((await all<{ id: string; email: string }>(`${at('/broadcasts', broadcast)}/recipients?type=${how}`).catch(gone)) ?? []).map((r) => r.email);
