/** Harvous HQ against a stand-in Slack, Harvous and Here's My Church, through the Worker's own doors. */
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changes } from '../review';
import worker, { HqRoom } from '../worker';
import { signedBySlack } from '../slack';
import { emailHtml, emailText, fromHtml, fromRichText, withoutQuoted } from '../words';
import { addresses } from '../room';

// Vite doesn't know node:sqlite, so it can't be a plain import.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const SECRET = 'shh';
const CHANNEL = 'C1';
const MAP_CHANNEL = 'C2';
const NOW = Date.parse('2026-12-28T16:00:00Z');

let calls: { method: string; body: any }[];
let harvous: { method: string; path: string; body: any }[];
let mapCalls: { path: string; body: any }[];
let sent: any[];
let tickets: any[];
let listsHeld: Promise<void> | null;
let requests: any[];
let edits: any[];
let approveAnswer: () => Response;
let moved: any[];
let churches: any[];
let viewClosed: boolean;
let mapAnswer: (path: string, body: any) => Response;
let slackDown: boolean;
let sendFails: Error | null;
let env: any;
let ts: number;
let waits: Promise<unknown>[];

/** A Durable Object's SQLite, which runs a statement when asked, not when its rows are read. */
function memory() {
  const db = new DatabaseSync(':memory:');
  return {
    exec: (query: string, ...bindings: any[]) => {
      const rows = db.prepare(query).all(...bindings);
      return { toArray: () => rows };
    },
  };
}

const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
const settle = async () => {
  while (waits.length) await waits.shift();
};
const of = (method: string) => calls.filter((c) => c.method === method).map((c) => c.body);
const words = (x: unknown) => JSON.stringify(x);

function slackApi(method: string, body: any): any {
  if (slackDown) return { ok: false, error: 'internal_error' };
  switch (method) {
    case 'chat.postMessage':
      return { ok: true, ts: `${++ts}.000100` };
    case 'users.info':
      return { ok: true, user: { name: 'x', profile: { real_name: body.user === 'U1' ? 'Derek' : 'Stranger', email: body.user === 'U1' ? 'Me@Team.test' : 'no@else.test' } } };
    case 'files.getUploadURLExternal':
      return { ok: true, upload_url: 'https://files.slack.com/upload/1', file_id: 'F1' };
    case 'views.open':
      return { ok: true, view: { id: 'V9' } };
    case 'views.update':
      return viewClosed ? { ok: false, error: 'not_found' } : { ok: true };
    default:
      return { ok: true };
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  calls = []; harvous = []; mapCalls = []; sent = []; tickets = []; requests = []; edits = []; waits = [];
  moved = []; churches = []; viewClosed = false;
  ts = 1000; slackDown = false; sendFails = null; listsHeld = null;
  approveAnswer = () => Response.json({ success: true });
  mapAnswer = () => Response.json({ success: true });

  vi.stubGlobal('fetch', async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    if (url.host === 'slack.com') {
      const method = url.pathname.replace('/api/', '');
      const raw = String(init.body);
      const body = raw.startsWith('{') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
      calls.push({ method, body });
      return Response.json(slackApi(method, body));
    }
    if (url.host === 'files.slack.com') return init.method === 'POST' ? new Response('OK') : new Response('file bytes');
    if (url.host === 'hooks.slack.com') {
      calls.push({ method: 'respond', body: JSON.parse(init.body) });
      return new Response('ok');
    }
    if (url.host === 'harvous.fly.dev') {
      if (init.headers.Authorization !== 'Bearer admin') return Response.json({ error: 'Unauthorized' }, { status: 401 });
      const path = url.pathname.replace('/api/admin/', '') + url.search;
      const body = init.body ? JSON.parse(init.body) : undefined;
      harvous.push({ method: init.method, path, body });
      if (path.startsWith('support/tickets?')) await listsHeld;
      if (path.startsWith('support/tickets?')) return Response.json({ tickets: tickets.filter((t) => t.status === 'open') });
      if (path.startsWith('support/tickets/')) {
        const t = tickets.find((x) => x.id === path.split('/')[2]);
        if (!t) return Response.json({ error: 'Ticket not found' }, { status: 404 });
        if (body?.status) t.status = body.status;
        if (body?.replied) t.repliedAt = new Date().toISOString();
        return Response.json({ ticket: t });
      }
      if (path.startsWith('church-applications?')) return Response.json({ applications: requests.filter((r) => r.status === url.searchParams.get('status')) });
      if (path.endsWith('/approve') || path.endsWith('/decline')) return approveAnswer();
    }
    throw new Error(`Nothing answers ${url}`);
  });

  const sql = memory();
  env = {
    SLACK_BOT_TOKEN: 'xoxb', SLACK_SIGNING_SECRET: SECRET, SLACK_CHANNEL: CHANNEL, HQ_TEAM: 'me@team.test',
    HARVOUS_ADMIN_SECRET: 'admin', HMC_CHANNEL: MAP_CHANNEL,
    HARVOUS_API: 'https://harvous.fly.dev', HARVOUS_APP: 'https://app.harvous.com', HMC_SITE: 'https://heresmychurch.com',
    MAILBOXES: {
      'derek@harvous.com': { product: 'harvous' },
      'hey@heresmychurch.com': { product: 'hmc', sendAs: 'updates@mail.heresmychurch.com', alias: 'hmc@harvous.com' },
    },
    EMAIL: {
      send: async (m: any) => {
        if (sendFails) throw sendFails;
        sent.push(m);
        return { messageId: `out${sent.length}@harvous.com` };
      },
    },
    HMC_API: {
      fetch: async (url: string, init: any) => {
        const path = new URL(url).pathname.replace('/moderate/', '') + new URL(url).search;
        const body = init.body ? JSON.parse(init.body) : undefined;
        mapCalls.push({ path, body });
        return path === 'pending' ? Response.json({ pendingSuggestions: edits, pendingChurches: churches, pendingReverifyChurches: moved }) : mapAnswer(path, body);
      },
    },
  };
  const room = new HqRoom({ storage: { sql } }, env);
  env.HQ = { idFromName: (n: string) => n, get: () => ({ fetch: (u: string, i: any) => room.fetch(new Request(u, i)) }) };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function slack(path: string, body: string, secret = SECRET): Promise<any> {
  const at = String(Math.floor(Date.now() / 1000));
  const headers = { 'x-slack-request-timestamp': at, 'x-slack-signature': `v0=${createHmac('sha256', secret).update(`v0:${at}:${body}`).digest('hex')}` };
  const res = await worker.fetch(new Request(`https://hq.test/slack/${path}`, { method: 'POST', body, headers }), env, ctx);
  await settle();
  const text = await res.text();
  return { status: res.status, body: text ? (text.startsWith('{') ? JSON.parse(text) : text) : null };
}
/** As Harvous's API tells HQ (server/utils/admin-changed.ts). */
async function changed(what: string, secret = 'admin'): Promise<number> {
  const at = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ what });
  const headers = { 'x-hq-timestamp': at, 'x-hq-signature': `v0=${createHmac('sha256', secret).update(`v0:${at}:${body}`).digest('hex')}` };
  return (await worker.fetch(new Request('https://hq.test/harvous/changed', { method: 'POST', body, headers }), env, ctx)).status;
}
const command = (text: string, user = 'U1', name = '/hq', channel = CHANNEL) =>
  slack('command', new URLSearchParams({ command: name, text, user_id: user, channel_id: channel, trigger_id: 'T', response_url: 'https://hooks.slack.com/x' }).toString());
const interact = (payload: any) => slack('interactive', new URLSearchParams({ payload: JSON.stringify({ user: { id: 'U1' }, trigger_id: 'T', response_url: 'https://hooks.slack.com/x', ...payload }) }).toString());
const press = (action_id: string, value: string, whisper = false) =>
  interact({ type: 'block_actions', actions: [{ action_id, value }], channel: { id: CHANNEL }, container: { is_ephemeral: whisper, message_ts: '1.1' } });
let events = 0;
const say = (text: string, thread: string, extra: any = {}) =>
  slack('events', JSON.stringify({ type: 'event_callback', event_id: `E${++events}`, event: { type: 'message', channel: CHANNEL, user: 'U1', ts: '9999.1', thread_ts: thread, text, ...extra } }));
const tick = async (minutes = 0) => {
  vi.setSystemTime(Date.now() + minutes * 60_000);
  await worker.scheduled({ scheduledTime: Date.now() }, env);
};

function mail(headers: Record<string, string>, body = 'Hello there', to = 'derek@harvous.com') {
  const raw = Object.entries({ From: 'Jo Hill <jo@grace.org>', To: to, Subject: 'A question', 'Message-ID': '<a1@grace.org>', ...headers })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n');
  const forwarded: string[] = [];
  const rejected: string[] = [];
  const message = { from: 'jo@grace.org', to, raw: new TextEncoder().encode(`${raw}\r\n\r\n${body}`).buffer as ArrayBuffer, forward: async (x: string) => void forwarded.push(x), setReject: (x: string) => void rejected.push(x) };
  return { message, forwarded, rejected };
}
const receive = async (headers: Record<string, string> = {}, body?: string, to?: string) => {
  const m = mail(headers, body, to);
  await worker.email(m.message, env);
  return m;
};
const form = (over: any = {}, meta: any = {}, id = 'V1') =>
  interact({
    type: 'view_submission',
    view: {
      id, callback_id: 'email', private_metadata: JSON.stringify(meta),
      state: { values: {
        from: { value: { selected_option: { value: 'derek@harvous.com' } } }, to: { value: { value: 'jo@grace.org' } }, cc: { value: { value: null } }, subject: { value: { value: 'Hello' } },
        message: { value: { rich_text_value: { elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: 'Hi ' }, { type: 'text', text: 'Jo', style: { bold: true } }] }] } } },
        files: { value: { files: [] } }, ...over,
      } },
    },
  });

const TICKET = { id: 'sup1', ticketNumber: 12, topic: 'Bug', message: 'It broke <!channel>', userName: 'Ann', userEmail: 'ann@church.org', status: 'open', createdAt: '2026-12-28T15:00:00Z' };
const REQUEST = { id: 'app1', status: 'pending', name: 'Grace Church', city: 'Austin', state: 'TX', country: 'US', applicantUserId: 'u1', applicantName: 'Pat Lee', applicantRole: 'Pastor', contactEmail: 'pat@grace.org', source: 'app', createdAt: '2026-12-28T15:00:00Z' };
const edit = (n: number, over: any = {}) => ({ churchId: `TX-${n}`, field: 'phone', proposedValue: '555', currentValue: '444', churchName: `Church ${n}`, churchCity: 'Austin', churchState: 'TX', churchShortId: '12345678', reviewVersion: `v${n}`, ...over });

describe('the doors', () => {
  it('turns away what Slack did not sign, and signatures older than five minutes', async () => {
    expect((await slack('command', 'text=', 'wrong')).status).toBe(403);
    const at = String(NOW / 1000 - 301);
    const sig = `v0=${createHmac('sha256', SECRET).update(`v0:${at}:x`).digest('hex')}`;
    expect(await signedBySlack(SECRET, new Headers({ 'x-slack-request-timestamp': at, 'x-slack-signature': sig }), 'x')).toBe(false);
  });
  it('does not exist until Slack is set up', async () => {
    delete env.SLACK_CHANNEL;
    expect((await command('')).status).toBe(404);
    await tick();
    expect(calls).toEqual([]);
  });
  it('answers Slack when it checks the events address', async () => {
    expect((await slack('events', JSON.stringify({ type: 'url_verification', challenge: 'abc' }))).body).toEqual({ challenge: 'abc' });
  });
  it('lets nobody outside the team ask, press or email', async () => {
    tickets = [TICKET];
    await tick();
    expect((await command('tickets', 'U2')).body.text).toContain('Only the Harvous team');
    await interact({ user: { id: 'U2' }, type: 'block_actions', actions: [{ action_id: 'ticket.close', value: 'ticket:sup1' }], channel: { id: CHANNEL } });
    expect(harvous.some((h) => h.method === 'PATCH')).toBe(false);
    await receive();
    await say('hi', '1002.000100', { user: 'U2' });
    expect(sent).toEqual([]);
    expect(words(of('chat.postMessage').at(-1))).toContain('Nothing went out');
  });
});

describe('mail', () => {
  it('posts an email, sends the reply typed in its thread, and keeps the answer there', async () => {
    await receive({ Cc: 'sam@grace.org, hmc@harvous.com' });
    const [first] = of('chat.postMessage');
    expect(words(first)).toContain('A question');
    expect(words(of('chat.update')[0])).toContain('Mark done');

    await say('Thanks *Jo*, see <https://harvous.com|the site>', '1001.000100');
    expect(sent[0]).toMatchObject({
      from: { email: 'derek@harvous.com', name: 'Derek' }, to: ['jo@grace.org'], cc: ['sam@grace.org'], subject: 'Re: A question',
      text: 'Thanks *Jo*, see the site (https://harvous.com)', headers: { 'In-Reply-To': '<a1@grace.org>', References: '<a1@grace.org>' },
    });
    expect(sent[0].html).toContain('<strong>Jo</strong>');
    expect(words(of('chat.update').at(-1))).toContain('Waiting on Jo Hill');

    await receive({ 'Message-ID': '<a2@grace.org>', 'In-Reply-To': '<out1@harvous.com>', Subject: 'Re: A question' }, 'Got it\r\n\r\nOn Mon, Derek wrote:\r\n> Thanks');
    const answer = of('chat.postMessage').at(-1);
    expect(answer).toMatchObject({ thread_ts: '1001.000100', reply_broadcast: true });
    expect(words(answer)).toContain('Got it');
    expect(words(answer)).not.toContain('Thanks');
  });
  it('keeps notes, bot posts and repeats in Slack', async () => {
    await receive();
    await say('note: ask Sam first', '1001.000100');
    await say('hi', '1001.000100', { bot_id: 'B1' });
    await say('hi', '1001.000100', { subtype: 'message_changed' });
    await say('not an email thread', '5.5');
    expect(sent).toEqual([]);
    events = 50;
    await say('hi', '1001.000100');
    events = 50;
    await say('hi', '1001.000100');
    expect(sent).toHaveLength(1);
  });
  it('takes the same message once, and passes over its own', async () => {
    await receive();
    await receive();
    await receive({ 'Message-ID': '<b@x>', 'X-Harvous-HQ': '1' });
    expect(of('chat.postMessage')).toHaveLength(1);
  });
  it("answers for Here's My Church from its own sender, with replies to its address", async () => {
    await receive({}, 'Hi', 'hmc@harvous.com');
    expect(words(of('chat.postMessage')[0])).toContain("Here's My Church");
    expect(of('chat.postMessage')[0].channel).toBe(MAP_CHANNEL);
    await say('Hello', '1001.000100', { channel: MAP_CHANNEL });
    expect(sent[0]).toMatchObject({ from: { email: 'updates@mail.heresmychurch.com' }, replyTo: 'hey@heresmychurch.com' });
  });
  it('never loses mail Slack could not take, and takes it on a second try', async () => {
    slackDown = true;
    expect((await receive()).rejected).toHaveLength(1);
    env.MAIL_FALLBACK_TO = 'safe@else.test';
    expect(await receive()).toMatchObject({ forwarded: ['safe@else.test'], rejected: [] });
    env.MAIL_COPY_TO = 'copy@else.test';
    expect(await receive()).toMatchObject({ forwarded: ['copy@else.test'], rejected: [] });
    slackDown = false;
    calls = [];
    expect(await receive()).toMatchObject({ forwarded: ['copy@else.test'], rejected: [] });
    expect(of('chat.postMessage')).toHaveLength(1);
  });
  it('brings files over', async () => {
    const body = ['--b', 'Content-Type: text/plain', '', 'See attached', '--b', 'Content-Type: application/pdf; name="plan.pdf"', 'Content-Disposition: attachment; filename="plan.pdf"', 'Content-Transfer-Encoding: base64', '', btoa('pdf'), '--b--', ''].join('\r\n');
    await receive({ 'MIME-Version': '1.0', 'Content-Type': 'multipart/mixed; boundary=b' }, body);
    expect(of('files.completeUploadExternal')[0]).toMatchObject({ channel_id: CHANNEL, thread_ts: '1001.000100', files: [{ title: 'plan.pdf' }] });
  });
  it('starts an email from the form, once, and threads the answer', async () => {
    expect((await command('jo@grace.org', 'U1', '/email')).status).toBe(200);
    expect(words(of('views.open')[0])).toContain('jo@grace.org');
    await form();
    await form();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: ['jo@grace.org'], text: 'Hi *Jo*' });
    expect(words(of('chat.update'))).toContain('✓ Sent');
    // This mail app dropped the references.
    await receive({ Subject: 'RE: Hello' });
    expect(of('chat.postMessage').at(-1).thread_ts).toBe('1001.000100');
  });
  it('says what is wrong in the form, and leaves the words behind when sending fails', async () => {
    const bad = await form({ to: { value: { value: 'jo at grace' } }, subject: { value: { value: '' } } });
    expect(bad.body.response_action).toBe('errors');
    expect(Object.keys(bad.body.errors)).toEqual(['to', 'subject']);
    sendFails = new Error('daily quota exceeded');
    await form();
    const last = words(of('chat.update').at(-1));
    expect(last).toContain('daily quota exceeded');
    expect(last).toContain('> Hi *Jo*');
  });
});

describe('support tickets', () => {
  beforeEach(async () => {
    tickets = [{ ...TICKET }];
    await tick();
  });
  it('posts each once, with nothing in it able to ping the channel', async () => {
    await tick(5);
    expect(of('chat.postMessage')).toHaveLength(1);
    expect(words(of('chat.postMessage'))).not.toContain('<!channel>');
    expect(words(of('chat.postMessage'))).toContain('/admin?item=t%3Asup1');
  });
  it('closes from Slack', async () => {
    await press('ticket.close', 'ticket:sup1');
    expect(harvous.at(-1)).toMatchObject({ method: 'PATCH', body: { status: 'closed', read: true } });
    expect(words(of('chat.update').at(-1))).toContain('Closed by Derek');
  });
  it('notices one closed in admin', async () => {
    tickets[0].status = 'closed';
    await tick(5);
    expect(words(of('chat.update').at(-1))).toContain('✓ Closed');
  });
  it('replies by email in the ticket’s own thread, and the answer comes back to it', async () => {
    await press('ticket.reply', 'ticket:sup1');
    const view = of('views.open')[0].view;
    expect(words(view)).toContain('ann@church.org');
    await form({ to: { value: { value: 'ann@church.org' } } }, JSON.parse(view.private_metadata));
    expect(of('chat.postMessage').at(-1).thread_ts).toBe('1001.000100');
    expect(harvous.some((h) => h.body?.replied === true)).toBe(true);
    await receive({ From: 'ann@church.org', 'In-Reply-To': '<out1@harvous.com>' });
    expect(of('chat.postMessage').at(-1)).toMatchObject({ thread_ts: '1001.000100', reply_broadcast: true });
  });
  it('does not flood the channel the first time', async () => {
    const fresh = Array.from({ length: 30 }, (_, i) => ({ ...TICKET, id: `n${i}` }));
    env.HQ = undefined;
    const room = new HqRoom({ storage: { sql: memory() } }, env);
    calls = [];
    tickets = fresh;
    await room.run({ kind: 'tick', at: NOW });
    await room.run({ kind: 'tick', at: NOW + 300_000 });
    expect(of('chat.postMessage')).toHaveLength(10);
  });
});

describe('when Harvous says something changed', () => {
  it('posts a new ticket and redraws one answered or closed in admin, without waiting for the schedule', async () => {
    tickets = [{ ...TICKET }];
    expect(await changed('ticket')).toBe(202);
    await settle();
    expect(of('chat.postMessage')).toHaveLength(1);
    tickets[0].repliedAt = '2026-12-28T15:30:00Z';
    await changed('ticket');
    await settle();
    expect(words(of('chat.update').at(-1))).toContain('Replied');
    tickets[0].status = 'closed';
    await changed('ticket');
    await settle();
    expect(words(of('chat.update').at(-1))).toContain('✓ Closed');
  });
  it('redraws a church request approved in admin', async () => {
    requests = [{ ...REQUEST }];
    await tick();
    requests[0].status = 'approved';
    await changed('church');
    await settle();
    expect(words(of('chat.update').at(-1))).toContain('✓ Approved');
  });
  it('looks once more, not five times, when told five times at once', async () => {
    tickets = [{ ...TICKET }];
    let release = () => {};
    listsHeld = new Promise((done) => (release = done));
    for (let i = 0; i < 5; i++) await changed('ticket');
    await vi.waitFor(() => expect(harvous).toHaveLength(1));
    release();
    await settle();
    expect(harvous.filter((h) => h.path.startsWith('support/tickets?'))).toHaveLength(2);
    expect(of('chat.postMessage')).toHaveLength(1);
  });
  it('believes only Harvous, and only about what it posts', async () => {
    expect(await changed('ticket', 'guess')).toBe(403);
    expect(await changed('map')).toBe(400);
    env.HARVOUS_ADMIN_SECRET = undefined;
    expect(await changed('ticket', '')).toBe(403);
    await settle();
    expect(harvous).toHaveLength(0);
  });
});

describe('church requests', () => {
  it('approves once, and says so', async () => {
    requests = [{ ...REQUEST }];
    await tick();
    await press('church.approve', 'church:app1');
    await press('church.approve', 'church:app1');
    expect(harvous.filter((h) => h.path.endsWith('/approve'))).toHaveLength(1);
    expect(words(of('chat.update').at(-1))).toContain('Approved by Derek');
    expect(words(of('chat.postMessage')[0])).toContain('/admin?item=r%3Aapp1');
  });
  it('offers the setup link, not approval, before they have an account', async () => {
    requests = [{ ...REQUEST, applicantUserId: null }];
    await tick();
    const post = words(of('chat.postMessage')[0]);
    expect(post).toContain('church.setup');
    expect(post).not.toContain('church.approve');
  });
  it('shows why Harvous refused, only to whoever pressed, and leaves it open', async () => {
    requests = [{ ...REQUEST }];
    await tick();
    approveAnswer = () => Response.json({ error: 'Another church is already linked' }, { status: 409 });
    await press('church.approve', 'church:app1');
    expect(of('chat.postEphemeral').at(-1).text).toContain('Another church is already linked');
    approveAnswer = () => Response.json({ success: true });
    await press('church.approve', 'church:app1');
    expect(words(of('chat.update').at(-1))).toContain('Approved by Derek');
    expect(words(of('chat.postMessage')[0])).toContain('/admin?item=r%3Aapp1');
  });
  it('declines with the note from the form', async () => {
    requests = [{ ...REQUEST }];
    await tick();
    await press('church.decline', 'church:app1');
    await interact({ type: 'view_submission', view: { ...of('views.open')[0].view, id: 'V9', state: { values: { note: { value: { value: 'Try again in spring' } } } } } });
    expect(harvous.at(-1)).toMatchObject({ path: 'church-applications/app1/decline', body: { note: 'Try again in spring' } });
  });
});

describe("Here's My Church's map", () => {
  beforeEach(async () => {
    edits = [edit(1), edit(2)];
    await tick();
  });
  it('counts what was already waiting, then posts new edits', async () => {
    expect(of('chat.postMessage').map((m) => m.text)).toEqual([expect.stringContaining('2 changes are waiting')]);
    edits.push(edit(3));
    await tick(5);
    expect(of('chat.postMessage')).toHaveLength(1);
    await tick(30);
    expect(of('chat.postMessage').at(-1).text).toContain('Church 3');
  });
  it('goes through the queue one at a time, sending the version that was read', async () => {
    await command('map');
    expect(words(of('chat.postEphemeral').at(-1))).toContain('Church 1');
    await press('map.approve', 'map_edit:TX-1|phone', true);
    expect(mapCalls.at(-1)).toEqual({ path: 'approve/suggestion', body: { churchId: 'TX-1', field: 'phone', reviewVersion: 'v1' } });
    const next = of('respond').at(-1);
    expect(next.replace_original).toBe(true);
    expect(words(next)).toContain('Church 2');
    await press('map.reject', 'map_edit:TX-2|phone', true);
    expect(of('respond').at(-1).text).toContain('Nothing is waiting');
  });
  it('shows an edit again when it changed since', async () => {
    edits[0] = edit(1, { proposedValue: '777', reviewVersion: 'v1b' });
    mapAnswer = () => Response.json({ error: 'Changed' }, { status: 409 });
    await press('map.approve', 'map_edit:TX-1|phone', true);
    expect(words(of('respond').at(-1))).toContain('777');
  });
  it('asks before taking a church off the map', async () => {
    edits.push(edit(4, { field: 'reportClosed', proposedValue: 'true' }));
    await tick(30);
    expect(words(of('chat.postMessage').at(-1))).toContain('Take it off the map?');
  });
  it('keeps to its own channel, where /hq is about the map', async () => {
    edits.push(edit(3));
    await tick(30);
    expect(of('chat.postMessage').map((m) => m.channel)).toEqual([MAP_CHANNEL, MAP_CHANNEL]);
    await command('', 'U1', '/hq', MAP_CHANNEL);
    expect(words(of('chat.postEphemeral').at(-1))).toContain('Review (3)');
    mapAnswer = () => Response.json({ results: [{ id: 'TX-9', name: 'Grace Church', city: 'Austin', state: 'TX' }] });
    await command('grace austin', 'U1', '/hq', MAP_CHANNEL);
    expect(mapCalls.at(-1)?.path).toContain('/churches/search?limit=8&q=grace%20austin');
    expect(words(of('chat.postEphemeral').at(-1))).toContain('map.show');
    await command('map add Grace Church');
    expect(of('views.open').at(-1).view).toMatchObject({ callback_id: 'map_add' });
    expect(words(of('views.open').at(-1))).toContain('"initial_value":"Grace Church"');
  });
});

const CHURCH = {
  id: 'community-TX-9', shortId: '99999999', country: 'us', state: 'TX', lat: 30.1, lng: -97.2,
  fields: {
    name: 'Grace Church', address: JSON.stringify({ address: '1 Main St', city: 'Austin', state: 'TX', postcode: '78701', lat: 30.1, lng: -97.2 }),
    phone: '512-555-0100', website: 'https://grace.org', email: '', denomination: 'Baptist', serviceTimes: 'Sunday 9:00 AM', pastorName: '', languages: 'English', ministries: '', attendance: '120',
  },
};
const FORM = { name: 'Grace Church', street: '1 Main St', city: 'Austin', postcode: '78701', pin: '30.1, -97.2', denomination: 'Baptist', serviceTimes: 'Sunday 9:00 AM', phone: '512-555-0100', website: 'https://grace.org', email: '', pastorName: '', languages: 'English', ministries: '', attendance: '120' };
let hash = 0;
const send = (callback_id: string, meta: any, typed: Record<string, string>, id = 'V9') =>
  interact({
    type: 'view_submission',
    view: {
      id, callback_id, hash: `h${++hash}`, private_metadata: JSON.stringify({ place: { channel: MAP_CHANNEL, user: 'U1', ts: '', responseUrl: '', whisper: false }, ...meta }),
      state: { values: Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, { value: k === 'reason' ? { selected_option: { value: v } } : { value: v || null } }])) },
    },
  });

describe('reviewing churches from Slack', () => {
  const church = (fields = {}) => ({ ...CHURCH, fields: { ...CHURCH.fields, ...fields } });
  const window = () => of('views.update').at(-1).view;

  it('edits a church: sends only what changed, posts it, and undoes it', async () => {
    mapAnswer = (path) => (path === 'church/edit' ? Response.json({ success: true, church: church({ phone: '1' }), before: { phone: '512-555-0100' }, after: { phone: '1' }, errors: [] }) : Response.json({ church: church() }));
    await press('map.edit', CHURCH.id);
    expect(window().callback_id).toBe('map_edit');
    expect(words(window())).toContain('512-555-0100');
    const answer = await send('map_edit', { church: CHURCH.id }, { ...FORM, phone: '1' });
    expect(answer.body.response_action).toBe('update');
    expect(mapCalls.at(-1)).toEqual({ path: 'church/edit', body: { churchId: CHURCH.id, fields: { phone: '1' }, was: { phone: '512-555-0100' } } });
    expect(words(window())).toContain('Saved');
    const post = of('chat.postMessage').at(-1);
    expect(post.channel).toBe(MAP_CHANNEL);
    expect(words(post)).toContain('512-555-0100 → *1*');

    const undo = post.blocks.at(-1).elements.find((e: any) => e.action_id === 'map.undo');
    await press('map.undo', undo.value);
    expect(mapCalls.at(-1)?.body).toEqual({ churchId: CHURCH.id, fields: { phone: '512-555-0100' }, was: { phone: '1' } });
    expect(words(of('chat.update').at(-1))).toContain('Undone by Derek');
  });

  it('takes attendance as people write it', async () => {
    mapAnswer = (path) => (path === 'church/edit' ? Response.json({ success: true, church: church(), before: { attendance: '120' }, after: { attendance: '1500' }, errors: [] }) : Response.json({ church: church() }));
    await press('map.edit', CHURCH.id);
    expect((await send('map_edit', { church: CHURCH.id }, { ...FORM, attendance: 'lots' })).body.errors).toHaveProperty('attendance');
    await send('map_edit', { church: CHURCH.id }, { ...FORM, attendance: '1,500' });
    expect(mapCalls.at(-1)?.body).toMatchObject({ fields: { attendance: '1500' }, was: { attendance: '120' } });
  });

  it('keeps what was typed when the church changed meanwhile, even in a closed window', async () => {
    mapAnswer = (path) => (path === 'church/edit' ? Response.json({ error: 'Changed' }, { status: 409 }) : Response.json({ church: church({ phone: '2' }) }));
    await press('map.edit', CHURCH.id);
    await send('map_edit', { church: CHURCH.id }, { ...FORM, phone: '1' });
    expect(words(window())).toContain('Somebody changed this church');
    expect(words(window())).toContain('"initial_value":"1"');
    viewClosed = true;
    await send('map_edit', { church: CHURCH.id }, { ...FORM, phone: '1' });
    expect(words(of('chat.postEphemeral').at(-1))).toContain('Nothing was saved');
  });

  it('places the pin again for a new street, and not for a new postcode', () => {
    const at = (typed: any) => JSON.parse(changes(CHURCH as any, { ...FORM, ...typed }).fields.address);
    expect(at({ postcode: '78702' })).toMatchObject({ postcode: '78702', lat: 30.1, lng: -97.2, state: 'TX' });
    expect(at({ street: '2 Oak St' }).lat).toBeUndefined();
    expect(at({ street: '2 Oak St', pin: '30.5, -97.5' })).toMatchObject({ lat: 30.5, lng: -97.5 });
    expect(changes(CHURCH as any, FORM).fields).toEqual({});
  });

  it('adds a church, asking first when one like it is there', async () => {
    mapAnswer = (_path, body) => (body.confirmAdd ? Response.json({ success: true, church: church() }) : Response.json({ similar: [{ id: 'TX-1', name: 'Grace Chapel', city: 'Austin', state: 'TX' }] }));
    const typed = { ...FORM, state: 'TX', pin: '' };
    expect((await send('map_add', {}, { ...typed, pin: 'over there' })).body.errors).toHaveProperty('pin');
    await send('map_add', {}, typed);
    expect(window().callback_id).toBe('map_add_anyway');
    expect(words(window())).toContain('Grace Chapel');
    expect(of('chat.postMessage')).toHaveLength(0);
    await send('map_add_anyway', {}, {});
    expect(mapCalls.at(-1)?.body).toMatchObject({ name: 'Grace Church', address: '1 Main St', city: 'Austin', confirmAdd: true });
    expect(words(of('chat.postMessage').at(-1))).toContain('Derek added');
  });

  it('corrects an edit before approving it', async () => {
    edits = [edit(1)];
    await tick();
    mapAnswer = () => Response.json({ success: true, before: '444', after: '556' });
    await press('map.fix', 'map_edit:TX-1|phone', true);
    expect(of('views.open').at(-1).view.callback_id).toBe('map_fix');
    await send('map_fix', { item: 'map_edit:TX-1|phone' }, { value: '556' });
    expect(mapCalls.at(-1)).toEqual({ path: 'approve/suggestion', body: { churchId: 'TX-1', field: 'phone', value: '556', reviewVersion: 'v1' } });
    await press('map.undo', 'map_edit:TX-1|phone');
    expect(mapCalls.at(-1)?.body).toEqual({ churchId: 'TX-1', fields: { phone: '444' }, was: { phone: '556' } });
  });

  it('corrects a new church as it joins the map', async () => {
    churches = [{ id: 'community-TX-5', name: 'Hope', address: '1 Main St', city: 'Austin', state: 'TX', lat: 30, lng: -97 }];
    await tick();
    mapAnswer = (path) => Response.json(path === 'church/edit' ? { success: true, church: church({ name: 'Hope Church' }), before: { name: 'Hope' }, after: { name: 'Hope Church' }, errors: [] } : { success: true });
    await press('map.fix', 'map_church:community-TX-5');
    const boxes = { ...FORM, name: 'Hope Church', postcode: '', pin: '30, -97', denomination: '', serviceTimes: '', phone: '', website: '', languages: '', attendance: '' };
    await send('map_edit', { item: 'map_church:community-TX-5' }, boxes);
    expect(mapCalls.slice(-2)).toEqual([
      { path: 'approve/church', body: { churchId: 'community-TX-5' } },
      { path: 'church/edit', body: { churchId: 'community-TX-5', fields: { name: 'Hope Church' } } },
    ]);
  });

  it('takes a church off the map with a reason, and puts it back', async () => {
    mapAnswer = () => Response.json({ success: true, church: church() });
    await press('map.hide', JSON.stringify([CHURCH.id, 'Grace Church']));
    expect((await send('map_hide', { church: CHURCH.id }, {})).body.errors).toHaveProperty('reason');
    await send('map_hide', { church: CHURCH.id }, { reason: 'reportClosed' });
    expect(mapCalls.at(-1)).toEqual({ path: 'church/hide', body: { churchId: CHURCH.id, reason: 'reportClosed' } });
    expect(words(of('chat.postMessage').at(-1))).toContain('Put back');
    await press('map.restore', CHURCH.id);
    expect(mapCalls.at(-2)).toEqual({ path: 'restore', body: { churchId: CHURCH.id } });
  });

  it('lets a rejected edit through after all', async () => {
    edits = [edit(1)];
    await tick();
    await press('map.reject', 'map_edit:TX-1|phone');
    mapAnswer = () => Response.json({ success: true, church: church(), before: { phone: '444' }, after: { phone: '555' }, errors: [] });
    await press('map.apply', 'map_edit:TX-1|phone');
    expect(mapCalls.at(-1)).toEqual({ path: 'church/edit', body: { churchId: 'TX-1', fields: { phone: '555' } } });
  });

  it('shows details, history, what their website says, and both sides of a duplicate', async () => {
    edits = [edit(1), edit(2, { field: 'reportDuplicate', proposedValue: 'TX-3' })];
    moved = [{ churchId: 'TX-7', name: 'Old Hall', address: '9 Elm', city: 'Waco', state: 'TX' }];
    await tick();
    const said = () => words(of('chat.postEphemeral').at(-1));
    mapAnswer = (path) =>
      Response.json(
        path === 'evidence' ? { evidence: { verdict: 'contradicted', reason: 'Another number', quote: 'Call 777', sourceUrl: 'https://grace.org' } }
        : path.startsWith('/audit') ? { entries: [{ action: 'field_updated', field: 'phone', old_value: '1', new_value: '2', actor_type: 'ip', created_at: '2026-12-01T00:00:00Z' }] }
        : path === 'hidden' ? { hidden: [{ churchId: 'TX-8', name: 'Gone', city: 'Waco', state: 'TX', reason: 'reportClosed', hiddenAt: NOW }] }
        : { church: church() },
      );
    await press('map.show', CHURCH.id);
    expect(said()).toContain('Baptist');
    await press('map.history', CHURCH.id);
    expect(said()).toContain('a visitor: Phone: 1 → 2');
    await press('map.check', 'map_edit:TX-1|phone');
    expect(said()).toContain('something else');
    await press('map.compare', 'map_edit:TX-2|reportDuplicate');
    expect(said()).toContain('Said to be the same church');
    await command('map hidden');
    expect(said()).toContain('Closed, or doesn’t exist');
    await press('item.show', 'map_moved:TX-7');
    expect(words(calls.at(-1))).toContain('moved away from here');
  });
});

describe('the rest', () => {
  it('says what is still waiting, at 8 in the morning, once', async () => {
    tickets = [{ ...TICKET }];
    await tick();
    vi.setSystemTime(Date.parse('2026-12-30T14:02:00Z'));
    calls = [];
    await tick();
    await tick(5);
    const said = of('chat.postMessage').filter((m) => m.text.includes('Still waiting'));
    expect(said).toHaveLength(1);
    expect(said[0].text).toContain('1 support ticket');
  });
  it('says once when an app cannot be read for an hour', async () => {
    env.HARVOUS_ADMIN_SECRET = 'old';
    for (let i = 0; i < 20; i++) await tick(5);
    const said = of('chat.postMessage').filter((m) => m.text.includes("hasn't been able"));
    expect(said).toHaveLength(2); // Tickets, and requests.
  });
  it('finds things, and opens a menu', async () => {
    tickets = [{ ...TICKET }];
    await tick();
    await command('find broke');
    expect(words(of('chat.postEphemeral').at(-1))).toContain('Ann');
    await command('find 100%');
    expect(of('chat.postEphemeral').at(-1).text).toContain('Nothing here mentions');
    await command('');
    expect(words(of('chat.postEphemeral').at(-1))).toContain('Tickets (1)');
  });
});

describe('words', () => {
  it('keeps meaning between Slack and email', () => {
    expect(emailText('a &lt;b&gt; <mailto:x@y.z|x@y.z> <!here>')).toBe('a <b> x@y.z');
    expect(emailHtml('• one\n• two\n\n<script>')).toContain('<li>one</li><li>two</li>');
    expect(emailHtml('<script>alert(1)</script>')).not.toContain('<script>');
    expect(fromHtml('<style>x</style><p>Hi&nbsp;Jo</p><p><a href="https://a.b">here</a> &amp; there</p>')).toBe('Hi Jo\nhere (https://a.b) & there');
    expect(withoutQuoted('Yes\n\nOn Mon, X wrote:\n> old')).toBe('Yes');
    expect(fromRichText({ elements: [{ type: 'rich_text_list', style: 'ordered', elements: [{ elements: [{ type: 'text', text: 'a<b' }] }] }] })).toBe('1. a&lt;b');
    expect(addresses('Jo <jo@x.org>, sam@x.org;SAM@x.org')).toEqual({ found: ['jo@x.org', 'sam@x.org'], wrong: null });
  });
});
