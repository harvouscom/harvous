import { AppError, failure, HarvousApi, HmcApi, type ChurchRequest, type Ticket } from './apps';
import * as posts from './posts';
import { MAP, Review, type Desk } from './review';
import { Slack } from './slack';
import { Store, type ItemRow, type SqlStorage, type ThreadRow, type ThreadStatus } from './store';
import type { Draft, Env, InboundMail, Job, Member, OutgoingMessage, Place, Product, RoomAnswer, SlackFile, SlackMessage } from './types';
import { clip, emailHtml, emailText, fromRichText, oneLine, plain } from './words';

/**
 * Harvous HQ's one room (a Durable Object, so two presses or a press and the schedule never
 * answer over each other). The Worker checks who is calling, then hands each thing here as a Job.
 *
 * Mail works as it does in Koati HQ. An email becomes a Slack thread; a reply typed in that
 * thread goes out as email, signed by whoever typed it, unless it starts with `note:`. Each
 * person has one thread per address until it's marked done. HQ never writes to anybody by
 * itself, so nothing here can loop.
 *
 * Tickets, church requests and map edits are read from the two apps on a schedule and posted
 * once each. A press calls the app's own admin API, then redraws the post. Harvous also says when
 * something changed, so what was decided in its admin is redrawn at once; the schedule is for
 * whatever that missed.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Room for the words in Slack's post of what was sent. */
const LONGEST_MESSAGE = 2800;
/** Cloudflare's most people on one email, To and Cc together. */
const MOST_PEOPLE = 50;
/** Files past this, in all, aren't sent; the thread says so. */
export const FILE_BUDGET = 15 * 1024 * 1024;
const MOST_FIRST_POSTS = 10;
/** What an item without a post is marked with, so it isn't given one later. */
const QUIET = 'quiet';
/** A `once` that tidying never clears. */
const FOREVER = Number.MAX_SAFE_INTEGER;

const NOTES = ['note:', '//'];
const isEmail = (text: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/.test(text);

/** The addresses in what somebody typed, and the first thing that isn't one. */
export function addresses(typed: string): { found: string[]; wrong: string | null } {
  const found: string[] = [];
  const bare = typed.replace(/[^,;<>\n]*<(?:mailto:)?([^<>|]+)(?:\|[^<>]*)?>/gi, ' $1 ');
  for (const part of bare.split(/[\s,;]+/).filter(Boolean)) {
    if (!isEmail(part)) return { found: [], wrong: clip(part, 60) };
    found.push(part.toLowerCase());
  }
  return { found: [...new Set(found)], wrong: null };
}

export class HqRoom implements Desk {
  private readonly store: Store;
  private readonly slack: Slack;
  private readonly harvous: HarvousApi;
  private readonly hmc: HmcApi;
  private readonly review: Review;
  private readonly lastLook = new Map<string, Promise<void>>();
  private readonly nextLook = new Map<string, Promise<void>>();

  constructor(ctx: { storage: { sql: SqlStorage } }, private readonly env: Env) {
    this.store = new Store(ctx.storage.sql);
    this.slack = new Slack(env);
    this.harvous = new HarvousApi(env);
    this.hmc = new HmcApi(env);
    this.review = new Review(env, this.store, this.slack, this.hmc, this);
  }

  async fetch(request: Request): Promise<Response> {
    return Response.json((await this.run((await request.json()) as Job)) ?? {});
  }

  async run(job: Job): Promise<RoomAnswer | Filed | void> {
    switch (job.kind) {
      case 'command':
        return this.command(job.form);
      case 'interactive':
        return this.interactive(job.payload);
      case 'answer':
        return this.slack.whisper(job.place, await this.answer(job.text, job.place.channel));
      case 'press':
        return this.press(job.action, job.value, job.place);
      case 'send':
        return this.send(job.member, job.draft);
      case 'decline':
        return this.decide(job.item, job.member, 'Declined', () => this.harvous.decline(this.refOf(job.item), job.note));
      case 'note':
        return this.addNote(job.member, job.item, job.note);
      case 'event':
        if (this.store.once(`event:${job.eventId}`)) await this.typed(job.event);
        return;
      case 'mail':
        return this.receive(job.mail);
      case 'tick':
        return this.tick(job.at);
      case 'changed':
        return this.quietly(job.what, () => this.look(job.what, Date.now()));
      case 'review':
        return this.review.run(job);
    }
  }

  private refOf(key: string): string {
    return this.store.item(key)?.ref ?? '';
  }

  // ── /hq and /email ──

  private get mailboxes(): string[] {
    return this.env.EMAIL ? Object.keys(this.env.MAILBOXES) : [];
  }

  private async command(form: Record<string, string>): Promise<RoomAnswer> {
    const member = await this.slack.member(form.user_id ?? '');
    const text = (form.text ?? '').trim();
    if (!member) return { body: { response_type: 'ephemeral', text: 'Only the Harvous team can use this.' } };

    const place: Place = { channel: form.channel_id ?? '', user: form.user_id, ts: '', responseUrl: form.response_url ?? '', whisper: false };

    // A form has to open while Slack's trigger is fresh, so it can't wait for later.
    const word = text.split(/\s+/)[0].toLowerCase();
    if (form.command === '/email' || (word === 'email' && this.mailboxes.length)) {
      const to = form.command === '/email' ? text : text.slice(5).trim();
      const failed = await this.openEmail(form.trigger_id ?? '', { to, from: this.mailboxIn(form.channel_id) });
      return failed ? { body: { response_type: 'ephemeral', text: failed } } : {};
    }

    const adding = text.match(this.inMap(place.channel) ? /^(?:map\s+)?add\b(.*)$/i : /^map\s+add\b(.*)$/i);
    if (adding && this.hmc.configured) {
      return (await this.review.openAdd(form.trigger_id ?? '', place, adding[1].trim())) ? {} : { body: { response_type: 'ephemeral', text: "Slack couldn't open the form. Try again." } };
    }
    return { later: { kind: 'answer', text, place } };
  }

  /** Here's My Church's address when asked from its channel; otherwise the form's own first choice. */
  private mailboxIn(channel: string | undefined): string | undefined {
    if (!this.env.HMC_CHANNEL || channel !== this.env.HMC_CHANNEL) return undefined;
    return this.mailboxes.find((m) => this.env.MAILBOXES[m].product === 'hmc');
  }

  private async openEmail(trigger: string, start: Parameters<typeof posts.emailForm>[1]): Promise<string | null> {
    if (!this.mailboxes.length) return "Email isn't set up in HQ yet.";
    return (await this.slack.openView(trigger, posts.emailForm(this.mailboxes, start))) ? null : "Slack couldn't open the form. Try again.";
  }

  /** In Here's My Church's own channel, where a bare `/hq` and anything that isn't a command are about the map. */
  private inMap(channel: string): boolean {
    return Boolean(this.hmc.configured && this.env.HMC_CHANNEL && channel === this.env.HMC_CHANNEL);
  }

  /** Each channel lists its own mail; anywhere else, and with only one channel, all of it. */
  private openMail(channel: string, limit?: number): ThreadRow[] {
    const all = this.store.threadsNotDone(limit);
    return this.env.HMC_CHANNEL && [this.env.HMC_CHANNEL, this.env.SLACK_CHANNEL].includes(channel) ? all.filter((t) => t.channel === channel) : all;
  }

  private async answer(text: string, channel: string): Promise<SlackMessage | string> {
    const inMap = this.inMap(channel);
    const [word, ...rest] = text.split(/\s+/);
    const about = rest.join(' ');
    try {
      switch (word.toLowerCase()) {
        case 'ticket':
        case 'tickets':
        case 'support':
          return await this.listFresh('ticket', 'open ticket', 'No open tickets');
        case 'church':
        case 'churches':
        case 'requests':
          return await this.listFresh('church', 'church request', 'No church requests waiting');
        case 'map':
        case 'edits':
          return await this.review.answer(about);
        case 'mail':
        case 'inbox':
        case 'threads': {
          const threads = this.openMail(channel, 100).slice(0, 20);
          return threads.length ? posts.threadList('Email threads', threads) : 'No email threads are open.';
        }
        case 'problems':
        case 'bugs':
          return this.harvous.configured ? posts.problemList(await this.harvous.problems(), this.env) : NO_HARVOUS;
        case 'numbers':
        case 'stats':
          return this.harvous.configured ? posts.numbers(await this.harvous.usage(7)) : NO_HARVOUS;
        case 'find':
          return about ? this.find(about) : 'Say what to look for, like `/hq find grace church`.';
        case '':
        case 'help':
          if (inMap) return this.review.menu(this.mailboxes.length ? this.openMail(channel, 100).length : null);
          return posts.menu(
            { tickets: this.store.countOpen(['ticket']), churches: this.store.countOpen(['church']), map: this.store.countOpen(MAP), mail: this.openMail(channel, 100).length },
            { harvous: this.harvous.configured, hmc: this.hmc.configured, mail: this.mailboxes.length > 0 },
          );
        default:
          return inMap ? await this.review.answer(text) : this.find(text);
      }
    } catch (error) {
      return failure(error);
    }
  }

  private async listFresh(kind: 'ticket' | 'church', one: string, none: string): Promise<SlackMessage | string> {
    if (!this.harvous.configured) return NO_HARVOUS;
    await this.look(kind, Date.now());
    const items = this.store.openItems([kind]);
    return items.length ? posts.itemList(`${items.length} ${one}${items.length === 1 ? '' : 's'}`, items, items.length) : `${none}.`;
  }

  private find(text: string): SlackMessage | string {
    const { items, threads } = this.store.find(text);
    if (!items.length && !threads.length) return `Nothing here mentions “${plain(clip(text, 80))}”. \`/hq\` shows what you can do.`;
    const blocks = [
      ...(items.length ? posts.itemList('Tickets, requests and map edits', items, items.length).blocks : []),
      ...(threads.length ? posts.threadList('Email', threads).blocks : []),
    ];
    return { text: `What mentions ${plain(clip(text, 80))}`, blocks };
  }

  // ── Buttons and forms ──

  private async interactive(payload: any): Promise<RoomAnswer> {
    const member = await this.slack.member(payload?.user?.id ?? '');
    const place: Place = {
      channel: payload?.channel?.id ?? payload?.container?.channel_id ?? '',
      user: payload?.user?.id ?? '',
      ts: payload?.message?.ts ?? payload?.container?.message_ts ?? '',
      responseUrl: payload?.response_url ?? '',
      whisper: payload?.container?.is_ephemeral === true,
    };
    if (!member) {
      if (payload?.type === 'view_submission') return { body: { response_action: 'clear' } };
      await this.slack.whisper({ ...place, whisper: false }, 'Only the Harvous team can do this.');
      return {};
    }

    if (payload.type === 'view_submission') return this.submitted(payload.view, member);

    if (payload.type === 'shortcut' && payload.callback_id === 'new_email') {
      await this.openEmail(payload.trigger_id ?? '', {});
      return {};
    }

    const press = payload.type === 'block_actions' ? payload.actions?.[0] : null;
    if (!press) return {};
    const action = String(press.action_id ?? '');
    const value = String(press.value ?? '');
    const trigger = String(payload.trigger_id ?? '');

    const map = await this.review.open(action, value, trigger, place);
    if (map) {
      if (map.failed) await this.slack.whisper({ ...place, whisper: false }, map.failed);
      return map.later ? { later: map.later } : {};
    }

    // These open a form, which can't wait.
    const failed = await this.openForm(action, value, trigger, place.channel);
    if (failed !== undefined) {
      if (failed) await this.slack.whisper({ ...place, whisper: false }, failed);
      return {};
    }
    // Links open in the browser; Slack tells us anyway.
    return action.startsWith('link.') ? {} : { later: { kind: 'press', action, value, place } };
  }

  /** undefined when the button isn't one that opens a form; otherwise what went wrong, or null. */
  private async openForm(action: string, value: string, trigger: string, channel: string): Promise<string | null | undefined> {
    if (action === 'menu.email') return this.openEmail(trigger, { from: this.mailboxIn(channel) });
    if (!['ticket.reply', 'ticket.note', 'church.email', 'church.setup', 'church.decline'].includes(action)) return undefined;

    const item = this.store.item(value);
    if (!item) return "HQ doesn't know that one any more.";
    const from = this.mailboxes.find((m) => this.env.MAILBOXES[m].product === 'harvous');

    if (action === 'ticket.reply') {
      const t: Ticket = item.data;
      return this.openEmail(trigger, { from, to: t.userEmail ?? '', subject: `Re: Your Harvous support request ${posts.ticketRef(t)}`, item: item.key });
    }
    if (action === 'church.email') {
      return this.openEmail(trigger, { from, to: item.data.contactEmail ?? '', subject: `${item.data.name} and Harvous`, item: item.key });
    }
    if (action === 'church.setup') {
      return this.openEmail(trigger, { from, to: item.data.contactEmail ?? '', subject: `Setting up ${item.data.name} on Harvous`, text: setupText(item.data, this.env), item: item.key });
    }
    const form = action === 'church.decline' ? posts.declineForm(item) : posts.noteForm(item);
    return (await this.slack.openView(trigger, form)) ? null : "Slack couldn't open the form. Try again.";
  }

  private submitted(view: any, member: Member): RoomAnswer {
    const map = this.review.submitted(view, member);
    if (map) return map;
    const values = view?.state?.values ?? {};
    const typed = (id: string) => String(values[id]?.value?.value ?? '').trim();
    const meta = JSON.parse(view?.private_metadata || '{}');
    // Slack sends a slow answer again: the same form is only ever acted on once.
    const first = () => this.store.once(`view:${view.id}`);

    if (view.callback_id === 'decline' || view.callback_id === 'note') {
      return first() ? { later: { kind: view.callback_id, member, item: String(meta.item), note: typed('note') } } : {};
    }
    if (view.callback_id !== 'email') return {};

    const from = String(values.from?.value?.selected_option?.value ?? '');
    const text = fromRichText(values.message?.value?.rich_text_value);
    const to = addresses(typed('to'));
    const cc = addresses(typed('cc'));
    const errors: Record<string, string> = {};
    if (!this.mailboxes.includes(from)) errors.from = 'Pick an address you can send from.';
    if (to.wrong) errors.to = `“${to.wrong}” isn't an email address.`;
    else if (!to.found.length) errors.to = 'Add an email address.';
    else if (to.found.length + cc.found.length > MOST_PEOPLE) errors.to = `An email can go to ${MOST_PEOPLE} people at most.`;
    if (cc.wrong) errors.cc = `“${cc.wrong}” isn't an email address.`;
    if (!typed('subject')) errors.subject = 'Write a subject.';
    if (!text) errors.message = 'Write a message.';
    else if (text.length > LONGEST_MESSAGE) errors.message = `Keep it under ${LONGEST_MESSAGE.toLocaleString('en-US')} characters.`;
    if (Object.keys(errors).length) return { body: { response_action: 'errors', errors } };
    if (!first()) return {};

    const draft: Draft = {
      from,
      to: to.found,
      cc: cc.found.filter((a) => !to.found.includes(a)),
      subject: oneLine(typed('subject')),
      text,
      files: values.files?.value?.files ?? [],
      ...(meta.item ? { item: String(meta.item) } : {}),
    };
    return { later: { kind: 'send', member, draft } };
  }

  private async press(action: string, value: string, place: Place): Promise<void> {
    const member = await this.slack.member(place.user);
    if (!member) return;

    if (action.startsWith('menu.')) return this.slack.whisper(place, await this.answer(value, place.channel));

    const mail = action.match(/^mail\.(open|waiting|done)$/);
    if (mail) return this.markThread(Number(value), mail[1] as ThreadStatus, member);

    const problem = action.match(/^problem\.(resolved|ignored)$/);
    if (problem) {
      try {
        await this.harvous.setProblem(value, problem[1] as 'resolved' | 'ignored');
        return this.slack.whisper(place, posts.problemList(await this.harvous.problems(), this.env));
      } catch (error) {
        return this.slack.whisper({ ...place, whisper: false }, failure(error));
      }
    }

    if (action.startsWith('map.')) return this.review.press(action, value, place, member);

    const item = this.store.item(value);
    if (!item) return this.slack.whisper({ ...place, whisper: false }, "HQ doesn't know that one any more.");

    switch (action) {
      case 'item.show':
        return this.slack.whisper({ ...place, whisper: false }, posts.itemPost(item, this.env));
      case 'ticket.close':
      case 'ticket.open': {
        const closing = action === 'ticket.close';
        if (item.open !== closing) return this.redraw(item);
        return this.act(place, async () => {
          const ticket = await this.harvous.patchTicket(item.ref, { status: closing ? 'closed' : 'open', ...(closing ? { read: true } : {}) });
          const by = `${closing ? 'Closed' : 'Reopened'} by ${member.name}`;
          await this.redraw(this.store.setItem(item.key, { open: !closing, data: ticket, note: by }), place);
          if (item.ts) await this.slack.post(this.placeOf(item), plain(by), item.ts);
        });
      }
      case 'church.approve':
        return this.act(place, () => this.decide(item.key, member, 'Approved', () => this.harvous.approve(item.ref), place));
    }
  }

  /** Where an item's post is, or would go. */
  private placeOf(item: ItemRow): string {
    return item.channel ?? this.slack.channelFor(productOfItem(item));
  }

  /** Runs what a press asked for; says so, only to whoever pressed, when the app refuses. */
  async act(place: Place, work: () => Promise<unknown>, recover?: (error: AppError) => Promise<boolean>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (recover && error instanceof AppError && (await recover(error))) return;
      await this.slack.whisper({ ...place, whisper: false }, failure(error));
    }
  }

  /** A final answer to a request or a map edit: told to the app first, then shown on its post. */
  async decide(key: string, member: Member, did: string, tell: () => Promise<unknown>, place?: Place): Promise<void> {
    const item = this.store.item(key);
    if (!item) return;
    // Two people pressing at once: the second finds it taken.
    if (!item.open || !this.store.once(`deciding:${key}`)) return;
    try {
      await tell();
      const by = `${did} by ${member.name}`;
      await this.redraw(this.store.setItem(key, { open: false, note: by }), place);
      if (item.ts && item.kind === 'church') await this.slack.post(this.placeOf(item), plain(by), item.ts);
    } catch (error) {
      // A form has closed by now, so its failure is said in the thread.
      if (did !== 'Declined') throw error;
      await this.slack.post(this.placeOf(item), failure(error), item.ts);
    } finally {
      this.store.forget(`deciding:${key}`);
    }
  }

  private async addNote(member: Member, key: string, note: string): Promise<void> {
    const item = this.store.item(key);
    if (!item) return;
    try {
      await this.harvous.addTicketNote(item.ref, `${member.name}: ${note}`.slice(0, 2000));
      await this.slack.post(this.placeOf(item), `:memo: ${plain(member.name)} noted: ${plain(note)}`, item.ts);
    } catch (error) {
      await this.slack.post(this.placeOf(item), `${failure(error)} The note was: ${plain(note)}`, item.ts);
    }
  }

  /** Draws the item's post again when it would look different, and the private copy it was pressed on. */
  async redraw(item: ItemRow, place?: Place): Promise<void> {
    const post = posts.itemPost(item, this.env);
    if (place?.whisper) await this.slack.whisper(place, post);
    const shown = JSON.stringify(post);
    if (!item.ts || !item.channel || shown === item.shown) return;
    if (await this.slack.update(item.channel, item.ts, post)) this.store.setPost(item.key, item.channel, item.ts, shown);
    // Its post was deleted in Slack; stop trying.
    else if (this.slack.lastError === 'message_not_found') this.store.setPost(item.key, null, null, QUIET);
  }

  // ── The schedule ──

  private async tick(now: number): Promise<void> {
    this.store.tidy(now);
    if (this.harvous.configured) {
      for (const kind of ['ticket', 'church'] as const) await this.quietly(kind, () => this.look(kind, now));
    }
    // The map's queue is a bigger read, on a database billed by the row, so it's looked at half-hourly.
    if (this.hmc.configured && now - Number(this.store.get('map_looked') ?? 0) >= 29 * MIN) {
      await this.quietly('map', () => this.review.look(now));
    }
    await this.quietly('morning', () => this.morning(now));
  }

  /** One app being down doesn't stop the rest. After an hour of it, the channel hears, once. */
  private async quietly(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      this.store.set(`failing:${what}`, '');
    } catch (error) {
      console.error(`[hq] ${what} failed`, error instanceof Error ? error.message : error);
      const [since, said] = (this.store.get(`failing:${what}`) || `${Date.now()}|`).split('|');
      const tell = !said && Date.now() - Number(since) > HOUR;
      this.store.set(`failing:${what}`, `${since}|${said || (tell ? 'said' : '')}`);
      if (tell) await this.slack.post(this.slack.channelFor(what === 'map' ? 'hmc' : 'harvous'), `:warning: HQ hasn't been able to check ${LOOKS[what] ?? what} for an hour. ${failure(error)}`);
    }
  }

  /**
   * One look at a time: an older list read slowly must not be drawn over a newer one. Asked again
   * while one waits its turn, that one will do, since it hasn't read anything yet.
   */
  private look(kind: 'ticket' | 'church', now: number): Promise<void> {
    const waiting = this.nextLook.get(kind);
    if (waiting) return waiting;
    const before = this.lastLook.get(kind) ?? Promise.resolve();
    const mine = before.catch(() => {}).then(() => {
      this.nextLook.delete(kind);
      return this.lookNow(kind, now);
    });
    this.nextLook.set(kind, mine);
    this.lastLook.set(kind, mine);
    return mine;
  }

  private async lookNow(kind: 'ticket' | 'church', now: number): Promise<void> {
    const rows: (Ticket | ChurchRequest)[] = kind === 'ticket' ? await this.harvous.openTickets() : await this.harvous.requests('pending');
    // The first look posts only the newest few; `/hq tickets` and `/hq churches` list them all.
    const first = this.store.once(`first:${kind}`, FOREVER);
    // The list comes newest first; post in the order they arrived.
    for (const [i, data] of [...rows.entries()].reverse()) {
      const key = `${kind}:${data.id}`;
      const was = this.store.item(key);
      if (first && i >= MOST_FIRST_POSTS) {
        this.store.putItem(key, kind, data.id, data, now);
        this.store.setPost(key, null, null, QUIET);
        continue;
      }
      // An older Harvous's list leaves out whether a ticket was answered; keep what we know.
      const known = kind === 'ticket' && was ? { repliedAt: was.data.repliedAt } : {};
      await this.show(this.store.putItem(key, kind, data.id, { ...known, ...data }, now));
    }

    const here = new Set(rows.map((r) => `${kind}:${r.id}`));
    const gone = this.store.openItems([kind]).filter((i) => !here.has(i.key));
    if (!gone.length) return;

    if (kind === 'ticket') {
      for (const item of gone) {
        const ticket = await this.harvous.ticket(item.ref).catch((e) => {
          if (e instanceof AppError && e.status === 404) return null;
          throw e;
        });
        if (ticket?.status === 'open') continue; // Past the end of the list.
        await this.redraw(this.store.setItem(item.key, { open: false, data: ticket ?? item.data, note: ticket ? null : 'Deleted' }));
      }
      return;
    }
    const decided = new Map((await Promise.all(['approved', 'declined', 'withdrawn'].map((s) => this.harvous.requests(s)))).flat().map((r) => [r.id, r]));
    for (const item of gone) await this.redraw(this.store.setItem(item.key, { open: false, data: decided.get(item.ref) ?? item.data }));
  }

  /** Posts an item the first time, and redraws it after that. `again` gives one that came back a new post. */
  async show(item: ItemRow, again = false): Promise<void> {
    if ((item.ts || item.shown === QUIET) && !again) return this.redraw(item);
    if (!this.store.once(`posting:${item.key}`)) return;
    try {
      const post = posts.itemPost(item, this.env);
      const channel = this.slack.channelFor(productOfItem(item));
      const ts = await this.slack.post(channel, post);
      if (ts) this.store.setPost(item.key, channel, ts, JSON.stringify(post));
    } finally {
      this.store.forget(`posting:${item.key}`);
    }
  }

  /** 8 AM Central: what has waited too long. Says nothing when nothing has. */
  private async morning(now: number): Promise<void> {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const today = `${part('year')}-${part('month')}-${part('day')}`;
    if (part('hour') !== '08' || this.store.get('morning') === today) return;
    this.store.set('morning', today);

    const some = (n: number, one: string, many: string) => (n ? `• ${n} ${n === 1 ? one : many}` : null);
    const hq = this.slack.channelFor('harvous');
    const map = this.slack.channelFor('hmc');
    for (const channel of new Set([hq, map])) {
      const lines = [
        some(this.store.threadsOpenSince(now - DAY, channel), 'email waiting on you for over a day (`/hq mail`)', 'emails waiting on you for over a day (`/hq mail`)'),
        channel === hq && some(this.store.countOpen(['ticket'], now - DAY), 'support ticket open for over a day (`/hq tickets`)', 'support tickets open for over a day (`/hq tickets`)'),
        channel === hq && some(this.store.countOpen(['church'], now - 2 * DAY), 'church request waiting over two days (`/hq churches`)', 'church requests waiting over two days (`/hq churches`)'),
        channel === map && some(this.store.countOpen(MAP, now - DAY), "change to review on Here's My Church (`/hq map`)", "changes to review on Here's My Church (`/hq map`)"),
      ].filter(Boolean);
      if (lines.length) await this.slack.post(channel, `*Still waiting*\n${lines.join('\n')}`);
    }
  }

  // ── Mail in ──

  private productOf(mailbox: string): Product {
    return this.env.MAILBOXES[mailbox]?.product ?? 'harvous';
  }

  /** The thread the Worker should put the mail's files in; null when there is nothing to post. */
  private async receive(mail: InboundMail): Promise<Filed> {
    // HQ's own mail, come back to one of our addresses (a cc to ourselves).
    if (mail.fromHq) return { thread: null };
    const seen = mail.messageId ? `mail:${mail.recipient}:${mail.messageId}` : null;
    if (seen && !this.store.once(seen)) return { thread: null };

    try {
      return await this.fileMail(mail);
    } catch (error) {
      // Not taken after all, so the sender's server may try again.
      if (seen) this.store.forget(seen);
      throw error;
    }
  }

  private async fileMail(mail: InboundMail): Promise<Filed> {
    const boxes = this.env.MAILBOXES;
    const known = Object.keys(boxes).find((m) => m === mail.recipient || boxes[m].alias === mail.recipient || boxes[m].sendAs === mail.recipient);
    const mailbox = known ?? mail.recipient;

    // The app emails a church request to us too; HQ has posted it with its buttons.
    if (known && mail.from.email === known && this.harvous.configured && mail.subject.startsWith('Church request: ')) return { thread: null };

    const earlier = this.store.emailByMessageIds(mail.references) ?? this.sameConversation(mailbox, mail);
    const open = earlier ? this.store.threadAt(earlier.thread_ts) : mail.automatic ? null : this.store.openThread(mailbox, mail.from.email);
    const thread = earlier?.thread_ts ?? open?.ts ?? null;

    const channel = thread ? this.channelAt(thread, mailbox) : this.slack.channelFor(this.productOf(mailbox));

    let ts: string | null;
    if (thread) {
      // Shown in the channel too, unless it answers an open thread somebody is likely watching.
      ts = await this.slack.post(channel, posts.laterMail(mail, !earlier), thread, !earlier || !open || open.status === 'done' || open.status === 'waiting');
    } else {
      const note = known ? null : `To ${plain(mailbox)}, which isn't one of HQ's addresses`;
      const post = posts.firstMail(mail, mailbox, this.productOf(mailbox), note);
      ts = await this.slack.post(channel, post);
      if (ts) this.startThread(mailbox, mail.from.email, mail.from.name, mail.subject, 'open', channel, ts, post);
    }
    if (!ts) throw new Error(`Slack didn't take the mail (${this.slack.lastError})`);

    this.store.addEmail({
      direction: 'in', mailbox, message_id: mail.messageId, from_email: mail.from.email, from_name: mail.from.name, reply_to: mail.replyTo,
      to: mail.to, cc: mail.cc, subject: clip(mail.subject, 490), refs: mail.references, body: mail.body.slice(0, 100_000), thread_ts: thread ?? ts, sent_by: null,
    });
    if (open) this.store.setThread(open.id, 'open', null, Date.now());
    const now = this.store.threadAt(thread ?? ts);
    if (now) await this.redrawThread(now);
    return { thread: thread ?? ts, channel };
  }

  /** The channel a thread is in: email's own, or a ticket's or request's that email was sent from. */
  private channelAt(thread: string, mailbox: string): string {
    return this.store.threadAt(thread)?.channel ?? this.store.itemAt(thread)?.channel ?? this.slack.channelFor(this.productOf(mailbox));
  }

  /** An answer whose mail app dropped the references: same person, same subject, to something we sent. */
  private sameConversation(mailbox: string, mail: InboundMail) {
    if (mail.automatic || !/^(re|aw|sv|antw)\s*:/i.test(mail.subject)) return null;
    const sent = this.store.lastSentTo(mailbox, mail.from.email);
    return sent && bareSubject(sent.subject) === bareSubject(mail.subject) ? sent : null;
  }

  private startThread(mailbox: string, person: string, name: string, subject: string, status: ThreadStatus, channel: string, ts: string, post: SlackMessage): ThreadRow {
    return this.store.addThread({
      mailbox, person_email: person, person_name: clip(name, 190), subject: clip(subject, 490), status, channel, ts, post, last_at: Date.now(),
    });
  }

  private redrawThread(t: ThreadRow): Promise<boolean> {
    return this.slack.update(t.channel, t.ts, posts.withThreadState(t, this.store.countInThread(t.ts)));
  }

  private async markThread(id: number, status: ThreadStatus, member: Member): Promise<void> {
    const was = this.store.thread(id);
    if (!was) return;
    const now = was.status === status ? was : this.store.setThread(id, status, member.name);
    await this.redrawThread(now);
    if (was.status !== status) await this.slack.post(was.channel, `${{ done: 'Marked done', waiting: 'Marked waiting', open: 'Reopened' }[status]} by ${plain(member.name)}`, was.ts);
  }

  // ── Mail out ──

  /** A message typed in the channel: a reply in a thread that has email goes out as email. */
  private async typed(event: any): Promise<void> {
    const { channel, ts, thread_ts: thread, subtype } = event ?? {};
    if (event?.type !== 'message' || event.bot_id || (subtype && subtype !== 'file_share') || !thread || thread === ts || ![this.slack.channelFor('harvous'), this.slack.channelFor('hmc')].includes(channel)) return;

    const text = String(event.text ?? '').trim();
    if (NOTES.some((n) => text.toLowerCase().startsWith(n))) return;
    const last = this.store.lastInThread(thread);
    if (!last) return;

    const member = await this.slack.member(event.user ?? '');
    if (!member) return void (await this.slack.post(channel, 'Only the Harvous team can send email from HQ. Nothing went out.', thread));

    const answering = this.store.lastInThread(thread, 'in') ?? last;
    const { to, cc } = this.recipients(answering);
    if (!to.length) return void (await this.slack.post(channel, 'This thread has nobody to write back to. Nothing went out.', thread));

    const words = emailText(text);
    if (!words && !event.files?.length) return;
    const subject = /^(re|aw|sv|antw)\s*:/i.test(answering.subject) ? answering.subject : `Re: ${answering.subject}`.trim();
    const refs = [...answering.refs, ...(answering.message_id ? [answering.message_id] : [])].slice(-20);
    const sent = await this.deliver(member, { from: last.mailbox, to, cc, subject, text, files: event.files ?? [] }, thread, refs, answering.message_id);
    if (!sent.ok) return void (await this.slack.post(channel, sent.why, thread));

    await this.slack.react(channel, ts, 'email');
    await this.sentInto(channel, thread, sent.leftOut);
  }

  /** Whoever wrote (their Reply-To when they gave one) and everyone else they wrote to, except us. */
  private recipients(answering: { direction: string; to: string[]; cc: string[]; reply_to: string | null; from_email: string }) {
    if (answering.direction === 'out') return { to: answering.to, cc: answering.cc };
    const ours = new Set(Object.entries(this.env.MAILBOXES).flatMap(([m, c]) => [m, c.sendAs, c.alias]));
    const to = [answering.reply_to || answering.from_email].filter((a) => a && !ours.has(a));
    return { to, cc: [...new Set([...answering.to, ...answering.cc])].filter((a) => !ours.has(a) && !to.includes(a)) };
  }

  /**
   * An email from the form. It's posted first, where its answers will come, then sent, so nothing
   * goes out that Slack has no thread for, and one that didn't go leaves its words behind.
   */
  private async send(member: Member, draft: Draft): Promise<void> {
    const item = draft.item ? this.store.item(draft.item) : null;
    const open = !item?.ts && draft.to.length === 1 ? this.store.openThread(draft.from, draft.to[0]) : null;
    const thread = item?.ts ?? open?.ts ?? null;
    const product = this.productOf(draft.from);
    const channel = (item?.ts ? item.channel : open?.channel) ?? this.slack.channelFor(product);
    const post = (state: string) => posts.writtenMail(member, draft, product, state);

    const ts = await this.slack.post(channel, post('Sending…'), thread);
    if (!ts) return console.error(`[hq] Slack didn't take a new email's post (${this.slack.lastError}), so it wasn't sent`);

    const sent = await this.deliver(member, draft, thread ?? ts, [], null);
    await this.slack.update(channel, ts, post(sent.ok ? posts.SENT : `:warning: ${sent.why}`));
    if (!sent.ok) return;

    if (!thread) this.startThread(draft.from, draft.to[0], '', draft.subject, 'waiting', channel, ts, post(posts.SENT));
    await this.sentInto(channel, thread ?? ts, sent.leftOut);

    if (item?.kind === 'ticket') {
      try {
        const ticket = await this.harvous.patchTicket(item.ref, { replied: true, read: true });
        await this.redraw(this.store.setItem(item.key, { data: ticket }));
      } catch (error) {
        await this.slack.post(channel, `The email went out, but the ticket isn't marked as replied. ${failure(error)}`, item.ts);
      }
    }
  }

  /** After an email went out: it's their move now. */
  private async sentInto(channel: string, thread: string, leftOut: string[]): Promise<void> {
    const t = this.store.threadAt(thread);
    if (t) await this.redrawThread(this.store.setThread(t.id, 'waiting', null, Date.now()));
    if (leftOut.length) await this.slack.post(channel, `Sent, without ${plain(leftOut.join(', '))}: HQ couldn't attach ${leftOut.length === 1 ? 'it' : 'them'}, or the email would be too big.`, thread);
  }

  private async deliver(
    member: Member, draft: Omit<Draft, 'item'>, thread: string, refs: string[], inReplyTo: string | null,
  ): Promise<{ ok: true; leftOut: string[] } | { ok: false; why: string }> {
    const box = this.env.MAILBOXES[draft.from];
    if (!box || !this.env.EMAIL) return { ok: false, why: `HQ can't send from ${plain(draft.from)}. Nothing went out.` };

    const { files, leftOut } = await this.files(draft.files);
    const text = emailText(draft.text);
    const from = box.sendAs ?? draft.from;
    const message: OutgoingMessage = {
      from: { email: from, name: member.name },
      to: draft.to,
      ...(draft.cc.length ? { cc: draft.cc } : {}),
      ...(box.sendAs ? { replyTo: draft.from } : {}),
      subject: draft.subject || '(No subject)',
      text: text || '(Files attached)',
      ...(text ? { html: emailHtml(draft.text) } : {}),
      headers: { 'X-Harvous-HQ': '1', ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}), ...(refs.length ? { References: refs.join(' ') } : {}) },
      ...(files.length ? { attachments: files } : {}),
    };

    let messageId: string;
    try {
      messageId = (await this.env.EMAIL.send(message)).messageId;
    } catch (error) {
      const why = error instanceof Error ? `${(error as { code?: string }).code ?? ''} ${error.message}`.trim() : 'unknown';
      console.error('[hq] Email Sending refused', why);
      return { ok: false, why: `Couldn't send this email, so nothing went out. Cloudflare said: ${plain(clip(why, 300))}` };
    }

    this.store.addEmail({
      direction: 'out', mailbox: draft.from, message_id: bracketed(messageId), from_email: from, from_name: member.name, reply_to: null,
      to: draft.to, cc: draft.cc, subject: clip(draft.subject, 490), refs, body: text, thread_ts: thread, sent_by: member.name,
    });
    return { ok: true, leftOut };
  }

  private async files(shared: SlackFile[]) {
    let budget = FILE_BUDGET;
    const files: NonNullable<OutgoingMessage['attachments']> = [];
    const leftOut: string[] = [];
    for (const file of shared) {
      const name = file.name ?? 'file';
      const bytes = (file.size ?? 0) <= budget ? await this.slack.download(file.url_private_download ?? file.url_private ?? '') : null;
      if (!bytes || bytes.byteLength > budget) {
        leftOut.push(name);
        continue;
      }
      budget -= bytes.byteLength;
      files.push({ filename: name, type: file.mimetype ?? 'application/octet-stream', disposition: 'attachment', content: base64(bytes) });
    }
    return { files, leftOut };
  }
}

/** The Slack thread some mail went into, for its files. */
type Filed = { thread: null } | { thread: string; channel: string };

const productOfItem = (item: ItemRow): Product => (item.kind.startsWith('map') ? 'hmc' : 'harvous');

const NO_HARVOUS = "Harvous isn't connected to HQ yet.";
const LOOKS: Record<string, string> = { ticket: 'support tickets', church: 'church requests', map: "Here's My Church's review queue", morning: 'what is still waiting' };

const bareSubject = (s: string) => oneLine(s.replace(/^(\s*(re|aw|sv|antw|fwd?)\s*:)+/i, '')).toLowerCase();

export function bracketed(id: string | null | undefined): string | null {
  const bare = (id ?? '').trim().replace(/^<|>$/g, '');
  return bare ? `<${bare}>` : null;
}

function setupText(r: ChurchRequest, env: Env): string {
  const first = (r.applicantName ?? '').trim().split(/\s+/)[0];
  return [
    first ? `Hi ${first},` : 'Hi,',
    '',
    `Thanks for asking about bringing ${r.name} to Harvous. The next step is to sign in, or create a free account, with this email address:`,
    '',
    `${env.HARVOUS_APP}/churches/start`,
    '',
    'Your request will already be there, and I will set your church up with you from there.',
  ].join('\n');
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
