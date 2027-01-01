/**
 * Harvous HQ: the private Slack app that runs Harvous and Here's My Church (docs/HARVOUS_HQ.md).
 *
 * This file is only the doors: Slack's three addresses, company mail, and the schedule. Each is
 * checked here and handed to the one room (room.ts) that does the work. Slack waits three
 * seconds for an answer, so what takes longer comes back as `later` and runs after it.
 */
import PostalMime, { type Address, type Email } from 'postal-mime';
import { bracketed, FILE_BUDGET, HqRoom } from './room';
import { signed, Slack, signedBySlack } from './slack';
import type { Env, InboundMail, Job, RoomAnswer } from './types';
import { fromHtml, plain, withoutQuoted } from './words';

export { HqRoom };

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

interface IncomingEmail {
  from: string;
  to: string;
  raw: ReadableStream | ArrayBuffer | string;
  forward(to: string): Promise<void>;
  setReject(reason: string): void;
}

async function room(env: Env, job: Job): Promise<any> {
  const res = await env.HQ.get(env.HQ.idFromName('hq')).fetch('https://hq/', { method: 'POST', body: JSON.stringify(job) });
  if (!res.ok) throw new Error(`The room answered ${res.status}`);
  return res.json();
}

async function slackAsks(env: Env, ctx: Ctx, job: Job): Promise<Response> {
  const answer = (await room(env, job)) as RoomAnswer;
  if (answer.later) ctx.waitUntil(room(env, answer.later).catch((e) => console.error('[hq] later failed', e)));
  return answer.body ? Response.json(answer.body) : new Response(null, { status: 200 });
}

/** Harvous's API says a ticket or church request changed, so look now instead of at the next five minutes. */
async function harvousChanged(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const body = await request.text();
  const ours = await signed(env.HARVOUS_ADMIN_SECRET ?? '', request.headers.get('x-hq-timestamp'), request.headers.get('x-hq-signature'), body);
  if (!ours) return new Response('That request was not signed by Harvous.', { status: 403 });
  const { what } = JSON.parse(body) as { what?: unknown };
  if (what !== 'ticket' && what !== 'church') return new Response('Bad request', { status: 400 });
  ctx.waitUntil(room(env, { kind: 'changed', what }).catch((e) => console.error('[hq] look failed', e)));
  return new Response(null, { status: 202 });
}

const people = (list: Address[] | undefined): string[] => [
  ...new Set((list ?? []).flatMap((a) => (a.group ? a.group : [a])).map((a) => (a.address ?? '').toLowerCase()).filter(Boolean)),
];

/** A parsed email in the shape the room reads. */
export function inbound(envelope: { from: string; to: string }, mail: Email): InboundMail {
  const header = (name: string) => (mail.headers.find((h) => h.key === name)?.value ?? '').trim().toLowerCase();
  const sender = (mail.from?.address || envelope.from).toLowerCase();
  const auto = header('auto-submitted');
  return {
    recipient: envelope.to.toLowerCase(),
    from: { email: sender, name: mail.from?.name ?? '' },
    replyTo: people(mail.replyTo)[0] ?? null,
    to: people(mail.to),
    cc: people(mail.cc),
    subject: mail.subject ?? '',
    body: withoutQuoted(mail.text?.trim() ? mail.text : fromHtml(mail.html ?? '')),
    messageId: bracketed(mail.messageId),
    references: [...new Set(`${mail.references ?? ''} ${mail.inReplyTo ?? ''}`.split(/\s+/).map(bracketed).filter((id): id is string => id !== null))],
    automatic:
      (auto !== '' && auto !== 'no') ||
      header('list-unsubscribe') !== '' ||
      header('list-id') !== '' ||
      ['bulk', 'list', 'junk'].includes(header('precedence')) ||
      /^(no-?reply|do-?not-?reply|notifications?|notify|alerts?|mailer-daemon|postmaster|bounces?)([+._-]|@)/.test(sender),
    fromHq: header('x-harvous-hq') !== '',
    fileNames: mail.attachments.map((a) => a.filename || 'attachment'),
  };
}

async function bringFiles(env: Env, channel: string, thread: string, mail: Email): Promise<void> {
  const slack = new Slack(env);
  const missed: string[] = [];
  let budget = FILE_BUDGET;
  for (const file of mail.attachments) {
    // A logo in somebody's signature isn't something they attached.
    if (file.disposition === 'inline' && file.contentId && file.mimeType.startsWith('image/')) continue;
    const name = file.filename || 'attachment';
    const bytes = typeof file.content === 'string' ? new TextEncoder().encode(file.content) : new Uint8Array(file.content);
    budget -= bytes.byteLength;
    if (budget < 0 || !(await slack.upload(channel, thread, name, bytes))) missed.push(name);
  }
  if (missed.length) await slack.post(channel, `:paperclip: Couldn't bring over ${plain(missed.join(', '))}.`, thread);
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST' || !Slack.configured(env)) return new Response('Not found', { status: 404 });
    if (pathname === '/harvous/changed') return harvousChanged(request, env, ctx);
    if (!pathname.startsWith('/slack/')) return new Response('Not found', { status: 404 });

    const body = await request.text();
    if (!(await signedBySlack(env.SLACK_SIGNING_SECRET!, request.headers, body))) return new Response('That request was not signed by Slack.', { status: 403 });

    if (pathname === '/slack/command') return slackAsks(env, ctx, { kind: 'command', form: Object.fromEntries(new URLSearchParams(body)) });
    if (pathname === '/slack/interactive') return slackAsks(env, ctx, { kind: 'interactive', payload: JSON.parse(new URLSearchParams(body).get('payload') ?? 'null') });
    if (pathname === '/slack/events') {
      const sent = JSON.parse(body);
      if (sent.type === 'url_verification') return Response.json({ challenge: sent.challenge });
      if (sent.event?.type === 'message' && sent.event_id) {
        ctx.waitUntil(room(env, { kind: 'event', eventId: sent.event_id, event: sent.event }).catch((e) => console.error('[hq] event failed', e)));
      }
      return new Response(null, { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  },

  /**
   * Mail to one of our addresses. With MAIL_COPY_TO, a copy goes there first, whatever happens
   * next. If Slack can't take it, it goes to MAIL_FALLBACK_TO; with neither, the sender hears it
   * didn't arrive. So no email is ever lost quietly.
   */
  async email(message: IncomingEmail, env: Env): Promise<void> {
    let copied = false;
    if (env.MAIL_COPY_TO) {
      try {
        await message.forward(env.MAIL_COPY_TO);
        copied = true;
      } catch (error) {
        console.error('[hq] copy failed', error);
      }
    }

    try {
      if (!Slack.configured(env)) throw new Error('Slack is not set up');
      const mail = await PostalMime.parse(message.raw as ArrayBuffer);
      const { thread, channel } = await room(env, { kind: 'mail', mail: inbound(message, mail) });
      // The words are in; a file that won't go over is said in the thread, not a reason to bounce.
      if (thread && mail.attachments.length) await bringFiles(env, channel, thread, mail).catch((e) => console.error('[hq] files failed', e));
      return;
    } catch (error) {
      console.error('[hq] mail did not reach Slack', error);
    }

    if (copied) return;
    if (env.MAIL_FALLBACK_TO) await message.forward(env.MAIL_FALLBACK_TO);
    else message.setReject('This address could not take the message just now. Please try again later.');
  },

  async scheduled(event: { scheduledTime: number }, env: Env): Promise<void> {
    if (Slack.configured(env)) await room(env, { kind: 'tick', at: event.scheduledTime });
  },
};
