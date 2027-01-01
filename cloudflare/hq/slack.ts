import type { Block, Env, Member, Place, Product, SlackMessage } from './types';

/** Harvous HQ's one way into Slack: a bot token for one workspace. */

const FIVE_MINUTES = 5 * 60;

/** True when Slack signed this body in the last five minutes. */
export const signedBySlack = (secret: string, headers: Headers, body: string, now?: number) => signed(secret, headers.get('x-slack-request-timestamp'), headers.get('x-slack-signature'), body, now);

/** Slack's way of signing a request, which Harvous's API uses too, with its own secret (server/utils/admin-changed.ts). */
export async function signed(secret: string, at: string | null, given: string | null, body: string, now = Date.now()): Promise<boolean> {
  if (!secret || !at || !given || !/^\d+$/.test(at) || Math.abs(now / 1000 - Number(at)) > FIVE_MINUTES) return false;

  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, bytes.encode(`v0:${at}:${body}`));
  const expected = `v0=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

  if (expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export class Slack {
  /** Why Slack refused the last call; null after one it took. */
  lastError: string | null = null;
  private people = new Map<string, { member: Member | null; until: number }>();

  constructor(private readonly env: Env) {}

  static configured(env: Env): boolean {
    return Boolean(env.SLACK_BOT_TOKEN && env.SLACK_SIGNING_SECRET && env.SLACK_CHANNEL);
  }

  /** Each product's own channel. Without HMC_CHANNEL, everything shares one. */
  channelFor(product: Product): string {
    return (product === 'hmc' && this.env.HMC_CHANNEL) || (this.env.SLACK_CHANNEL ?? '');
  }

  /** The new post's ts, or null when Slack didn't take it. `broadcast` shows a thread's post in the channel too. */
  async post(channel: string, message: SlackMessage | string, thread?: string | null, broadcast = false): Promise<string | null> {
    const { text, blocks } = typeof message === 'string' ? { text: message, blocks: [] as Block[] } : message;
    const answer = await this.call('chat.postMessage', {
      channel,
      text,
      ...(blocks.length ? { blocks } : {}),
      ...(thread ? { thread_ts: thread, ...(broadcast ? { reply_broadcast: true } : {}) } : {}),
      unfurl_links: false,
      unfurl_media: false,
    });
    return answer?.ts ?? null;
  }

  async update(channel: string, ts: string, message: SlackMessage): Promise<boolean> {
    return (await this.call('chat.update', { channel, ts, text: message.text, blocks: message.blocks })) !== null;
  }

  /** The new window's id, or null when Slack didn't open it. */
  async openView(trigger: string, view: Record<string, unknown>): Promise<string | null> {
    return (await this.call('views.open', { trigger_id: trigger, view }))?.view?.id ?? null;
  }

  /** False when the person has closed it. */
  async updateView(id: string, view: Record<string, unknown>): Promise<boolean> {
    return (await this.call('views.update', { view_id: id, view })) !== null;
  }

  async react(channel: string, ts: string, name: string): Promise<void> {
    await this.call('reactions.add', { channel, timestamp: ts, name });
  }

  /**
   * An answer only one person sees. A press on such an answer replaces it, so walking a list
   * doesn't pile up. HQ's own post comes first because an answer through a response_url wears
   * Slack's stand-in face; that is the way back when HQ isn't in the channel.
   */
  async whisper(place: Place, message: SlackMessage | string): Promise<void> {
    const { text, blocks } = typeof message === 'string' ? { text: message, blocks: [] as Block[] } : message;
    const body = { text, ...(blocks.length ? { blocks } : {}) };

    if (place.whisper && place.responseUrl) return this.respond(place.responseUrl, { ...body, replace_original: true });
    if (place.channel && place.user && (await this.call('chat.postEphemeral', { channel: place.channel, user: place.user, ...body }))) return;
    await this.respond(place.responseUrl, { ...body, response_type: 'ephemeral', replace_original: false });
  }

  private async respond(url: string, body: Record<string, unknown>): Promise<void> {
    if (!url.startsWith('https://hooks.slack.com/')) return;
    try {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      console.warn('[hq] could not answer in Slack');
    }
  }

  /** Who pressed or typed, when the email on their Slack profile is in HQ_TEAM. Anyone else is null. */
  async member(slackId: string): Promise<Member | null> {
    if (!slackId) return null;
    const known = this.people.get(slackId);
    if (known && known.until > Date.now()) return known.member;

    const user = (await this.call('users.info', { user: slackId }, true))?.user;
    // A lookup that failed is asked again next time, not remembered.
    if (!user) return null;

    const email = String(user.profile?.email ?? '').trim().toLowerCase();
    const team = (this.env.HQ_TEAM ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    // is_stranger: someone from another company, in a shared channel.
    const allowed = email !== '' && !user.is_stranger && !user.is_bot && team.includes(email);
    const member = allowed ? { slackId, email, name: String(user.profile?.real_name || user.name || email) } : null;
    this.people.set(slackId, { member, until: Date.now() + 10 * 60_000 });
    return member;
  }

  /** A file shared in a thread: ask for an address, send the bytes there, then say where it goes. */
  async upload(channel: string, thread: string, name: string, bytes: Uint8Array): Promise<boolean> {
    const ticket = await this.call('files.getUploadURLExternal', { filename: name, length: String(bytes.byteLength) }, true);
    if (!ticket?.upload_url || !ticket.file_id) return false;
    try {
      const sent = await fetch(ticket.upload_url, { method: 'POST', body: bytes as BodyInit });
      if (!sent.ok) return false;
    } catch {
      return false;
    }
    return (
      (await this.call('files.completeUploadExternal', {
        files: [{ id: ticket.file_id, title: name }],
        channel_id: channel,
        thread_ts: thread,
      })) !== null
    );
  }

  /** A file somebody shared here, read with HQ's token; null when Slack won't give it. */
  async download(url: string): Promise<Uint8Array | null> {
    // The token goes with the request, so it must never leave Slack.
    if (!url.startsWith('https://files.slack.com/')) return null;
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${this.env.SLACK_BOT_TOKEN}` } });
      // Without files:read Slack answers 200 with its sign-in page.
      if (!res.ok || (res.headers.get('content-type') ?? '').startsWith('text/html')) return null;
      return new Uint8Array(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  private async call(method: string, payload: Record<string, unknown>, form = false): Promise<any | null> {
    try {
      const res = await fetch(`https://slack.com/api/${method}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.SLACK_BOT_TOKEN}`,
          'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8',
        },
        body: form ? new URLSearchParams(payload as Record<string, string>).toString() : JSON.stringify(payload),
      });
      const answer = (await res.json().catch(() => null)) as any;
      this.lastError = answer?.ok === true ? null : String(answer?.error ?? `http_${res.status}`);
      if (this.lastError === null) return answer;
    } catch {
      this.lastError = 'unreachable';
    }
    console.warn(`[hq] Slack refused ${method}: ${this.lastError}`);
    return null;
  }
}
