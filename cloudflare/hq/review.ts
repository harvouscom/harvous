import { AppError, failure, type ChurchOnMap, type HmcApi, type MapEdit } from './apps';
import * as posts from './mapposts';
import type { MapFields } from './apps';
import { context } from './posts';
import type { Slack } from './slack';
import type { ItemKind, ItemRow, Store } from './store';
import type { Env, Member, Place, ReviewJob, RoomAnswer, SlackMessage } from './types';
import { clip, plain } from './words';

/**
 * Reviewing Here's My Church from Slack: the queue, and what a reviewer does beyond it, which is
 * to look a church up, fix it, add one, take one off the map or put it back.
 *
 * Every form answers in its own window. Slack wants to hear back in three seconds and the map can
 * take longer, so a form shows that it's working, then says what happened or comes back with the
 * words still in it. Each change a reviewer makes is posted with a way to undo it.
 */

/** Waiting on a reviewer. A `map_change` is a reviewer's own, and waits on nobody. */
export const MAP: ItemKind[] = ['map_church', 'map_edit', 'map_moved'];
/** One look posts this many new edits; the rest are counted in one line. */
const MOST_MAP_POSTS = 5;
const PLAIN_FIELDS = ['name', 'denomination', 'phone', 'website', 'email', 'serviceTimes', 'pastorName', 'languages', 'ministries', 'attendance'];

/** What the room does for every kind of item. */
export interface Desk {
  redraw(item: ItemRow, place?: Place): Promise<void>;
  show(item: ItemRow, again?: boolean): Promise<void>;
  decide(key: string, member: Member, did: string, tell: () => Promise<unknown>): Promise<void>;
  act(place: Place, work: () => Promise<unknown>, recover?: (error: AppError) => Promise<boolean>): Promise<void>;
}

const ADDRESS = ['address', 'reportRelocated'];
const privately = (place: Place): Place => ({ ...place, whisper: false });
const line = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

/** An address as the map takes it: JSON, or what somebody typed as "street, city, state". */
function address(value: unknown): Record<string, any> {
  const text = String(value ?? '').trim();
  if (text.startsWith('{')) {
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }
  const [street, city, state] = text.split(',').map((s) => s.trim());
  return { address: street ?? '', city: city ?? '', state: state ?? '' };
}

/** A church as the form's boxes hold it. */
export function boxes(fields: MapFields, at: { lat?: number; lng?: number } = {}): MapFields {
  const a = address(fields.address);
  return {
    ...Object.fromEntries(PLAIN_FIELDS.map((f) => [f, fields[f] ?? ''])),
    street: a.address ?? '', city: a.city ?? '', postcode: a.postcode ?? '',
    pin: at.lat != null && at.lng != null ? `${at.lat}, ${at.lng}` : '',
  };
}

function pin(typed: string): { lat: number; lng: number } | null {
  const m = typed.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? { lat: +m[1], lng: +m[2] } : null;
}

/** The fields whose boxes changed, as the map takes them, and what they were. */
export function changes(c: Pick<ChurchOnMap, 'fields' | 'lat' | 'lng'>, typed: MapFields): { fields: MapFields; was: MapFields } {
  const before = boxes(c.fields, c);
  const fields: MapFields = {};
  const same = (id: string) => (typed[id] ?? '').trim() === (before[id] ?? '').trim();
  for (const f of PLAIN_FIELDS) if (!same(f)) fields[f] = (typed[f] ?? '').trim();
  if (!['street', 'city', 'postcode', 'pin'].every(same)) {
    // A pin typed here wins. Without one it stays for a new postcode, and is looked up for a new street.
    const placed = !same('pin') ? pin(typed.pin ?? '') : same('street') && same('city') ? { lat: c.lat, lng: c.lng } : null;
    fields.address = JSON.stringify({ address: typed.street, city: typed.city, state: address(c.fields.address).state, postcode: typed.postcode, ...placed });
  }
  return { fields, was: Object.fromEntries(Object.keys(fields).map((f) => [f, c.fields[f] ?? ''])) };
}

export class Review {
  constructor(
    private readonly env: Env, private readonly store: Store, private readonly slack: Slack, private readonly hmc: HmcApi, private readonly desk: Desk,
  ) {}

  private get channel(): string {
    return this.slack.channelFor('hmc');
  }

  // ── Looking ──

  async look(now: number): Promise<void> {
    const { edits, churches, moved } = await this.hmc.pending();
    this.store.set('map_looked', String(now));
    // The first look finds everything already waiting: a count, not a flood.
    const started = this.store.get('map_started') !== null;

    const rows = [
      ...churches.map((c) => ({ key: `map_church:${c.id}`, kind: 'map_church' as const, ref: c.id, data: c })),
      ...moved.map((c) => ({ key: `map_moved:${c.churchId}`, kind: 'map_moved' as const, ref: c.churchId, data: c })),
      ...edits.map((e) => ({ key: `map_edit:${e.churchId}|${e.field}`, kind: 'map_edit' as const, ref: e.churchId, data: e })),
    ];
    let posted = 0;
    let more = 0;
    for (const row of rows) {
      const fresh = !this.store.item(row.key)?.open;
      const item = this.store.putItem(row.key, row.kind, row.ref, row.data, now);
      if (!fresh) await this.desk.redraw(item);
      else if (started && posted < MOST_MAP_POSTS) {
        await this.desk.show(item, true);
        posted++;
      } else more++;
    }

    const here = new Set(rows.map((r) => r.key));
    for (const item of this.store.openItems(MAP, 5000)) {
      if (!here.has(item.key)) await this.desk.redraw(this.store.setItem(item.key, { open: false, note: null }));
    }

    if (!started) this.store.set('map_started', String(now));
    if (more) {
      await this.slack.post(
        this.channel, `${more} ${started ? 'more ' : ''}${more === 1 ? 'change is' : 'changes are'} waiting for review on Here's My Church. \`/hq map\` goes through them.`,
      );
    }
  }

  next(after?: string, said?: string): SlackMessage | string {
    if (!this.hmc.configured) return "Here's My Church isn't connected to HQ yet.";
    const next = this.store.nextOpen(MAP, after);
    if (!next) return line(said, 'Nothing is waiting for review on the map.');
    const post = posts.mapPost(next, this.env, true);
    return { text: post.text, blocks: [context(line(said, `${this.store.countOpen(MAP)} waiting on Here's My Church`)), ...post.blocks] };
  }

  /** `/hq map`, and everything but the other commands in Here's My Church's own channel. */
  async answer(about: string): Promise<SlackMessage | string> {
    if (!this.hmc.configured || !about) return this.next();
    if (about === 'hidden') {
      const hidden = await this.hmc.hidden();
      return hidden.length ? posts.offTheMap(hidden) : 'Nothing has been taken off the map.';
    }
    const churches = await this.hmc.search(about);
    return churches.length
      ? posts.found(about, churches)
      : { text: 'Nothing found', blocks: [context(`No church on the map matches “${plain(clip(about, 80))}”. Try fewer words, or the city.`), ...posts.found(about, []).blocks.slice(-1)] };
  }

  menu(mail: number | null): SlackMessage {
    return posts.mapMenu(this.store.countOpen(MAP), mail);
  }

  // ── Forms ──

  openAdd(trigger: string, place: Place, name = ''): Promise<string | null> {
    return this.slack.openView(trigger, posts.churchForm({ place }, { name }, { adding: true }));
  }

  /** Opens what a button asks for, while Slack still lets us. undefined when it isn't one of these. */
  async open(action: string, value: string, trigger: string, place: Place): Promise<{ failed?: string; later?: ReviewJob } | undefined> {
    const answer = (view: string | null, later?: ReviewJob) => (view ? { later } : { failed: "Slack couldn't open the form. Try again." });
    switch (action) {
      case 'map.add':
        return answer(await this.openAdd(trigger, place, value));
      case 'map.edit': {
        const view = await this.slack.openView(trigger, posts.notice('Edit church', 'Getting this church…'));
        return answer(view, { kind: 'review', step: 'fill', viewId: view ?? '', churchId: value, place });
      }
      case 'map.hide': {
        const [church, name] = JSON.parse(value);
        return answer(await this.slack.openView(trigger, posts.hideForm({ place, church, name })));
      }
      case 'map.fix': {
        const item = this.store.item(value);
        if (!item?.open) return { failed: 'Somebody already reviewed that one.' };
        const meta = { place, item: item.key };
        if (item.kind === 'map_church') {
          return answer(await this.slack.openView(trigger, posts.churchForm(meta, boxes(asListing(item.data).fields, item.data), { fixing: true })));
        }
        return answer(await this.slack.openView(trigger, posts.fixForm(meta, item.data, proposal(item.data))));
      }
    }
    return undefined;
  }

  /** A form sent in. undefined when it isn't one of these. */
  submitted(view: any, member: Member): RoomAnswer | undefined {
    const form = String(view?.callback_id ?? '');
    if (!form.startsWith('map_')) return undefined;
    const meta: posts.FormMeta = JSON.parse(view.private_metadata || '{}');
    const values = view.state?.values ?? {};
    const typed: MapFields = Object.fromEntries(
      Object.entries<any>(values).map(([id, v]) => [id, String(v?.value?.value ?? v?.value?.selected_option?.value ?? '').trim()]),
    );
    const errors: Record<string, string> = {};
    if (typed.pin && !pin(typed.pin)) errors.pin = 'Write it as latitude, longitude, like 30.2672, -97.7431.';
    if (typed.website && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(typed.website)) errors.website = 'That doesn’t look like a web address.';
    if (typed.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(typed.email)) errors.email = 'That doesn’t look like an email address.';
    // Typed as people write it; the map keeps a plain number.
    if (typed.attendance) typed.attendance = typed.attendance.replace(/[,\s]/g, '');
    if (typed.attendance && !(/^\d+$/.test(typed.attendance) && +typed.attendance >= 1 && +typed.attendance <= 50_000)) errors.attendance = 'Write a number from 1 to 50,000.';
    if ('name' in typed && typed.name.length < 2) errors.name = 'Write the church’s name.';
    if (form === 'map_hide' && !typed.reason) errors.reason = 'Pick a reason.';
    if (Object.keys(errors).length) return { body: { response_action: 'errors', errors } };

    // Slack sends a slow answer again. The hash is new each time the window is, so a second try still counts.
    if (!this.store.once(`view:${view.id}:${view.hash ?? ''}`)) return {};
    const job = { kind: 'review' as const, viewId: String(view.id), member, place: meta.place };
    const working = (title: string, words: string) => ({ response_action: 'update', view: posts.notice(title, words) });
    switch (form) {
      case 'map_edit':
        return { body: working('Edit church', 'Saving…'), later: { ...job, step: 'save', churchId: meta.church ?? '', item: meta.item, typed } };
      case 'map_add':
        return { body: working('Add a church', 'Looking for the address, and for churches like it…'), later: { ...job, step: 'add', typed, anyway: false } };
      case 'map_add_anyway': {
        const kept = this.store.form(view.id);
        return kept ? { body: working('Add a church', 'Adding…'), later: { ...job, step: 'add', typed: kept, anyway: true } } : { body: { response_action: 'clear' } };
      }
      case 'map_fix':
        return { body: working('Edit, then approve', 'Approving…'), later: { ...job, step: 'fix', item: meta.item ?? '', typed } };
      case 'map_hide':
        return { body: working('Take off the map', 'Taking it off…'), later: { ...job, step: 'hide', churchId: meta.church ?? '', reason: typed.reason } };
    }
    return {};
  }

  async run(job: ReviewJob): Promise<void> {
    const title = { fill: 'Edit church', save: 'Edit church', add: 'Add a church', fix: 'Edit, then approve', hide: 'Take off the map' }[job.step];
    try {
      switch (job.step) {
        case 'fill':
          await this.fill(job.viewId, await this.hmc.church(job.churchId), job.place);
          return;
        case 'save':
          return await this.save(job);
        case 'add':
          return await this.add(job);
        case 'fix':
          return await this.fix(job);
        case 'hide': {
          const { church } = await this.hmc.hide(job.churchId, job.reason);
          await this.changed(job.member, { what: 'hide', church, reason: job.reason });
          return await this.say(job, title, `*${plain(church.fields.name)}* is off the map.`, true);
        }
      }
    } catch (error) {
      await this.say(job, title, failure(error));
    }
  }

  private async fill(viewId: string, church: ChurchOnMap, place: Place, typed?: MapFields, error?: string): Promise<boolean> {
    this.store.setForm(viewId, church);
    const where = church.claimed ? 'This church has claimed its listing and can edit it too.' : undefined;
    return this.slack.updateView(viewId, posts.churchForm({ place, church: church.id }, typed ?? boxes(church.fields, church), { where, error }));
  }

  private async save(job: Extract<ReviewJob, { step: 'save' }>): Promise<void> {
    const waiting = job.item ? this.store.item(job.item) : null;
    let church: ChurchOnMap | null = waiting ? asListing(waiting.data) : this.store.form(job.viewId);
    church ??= await this.hmc.church(job.churchId);

    // A new church goes on the map first, and then takes its corrections.
    if (waiting) {
      if (!waiting.open) return this.say(job, 'Fix this church', 'Somebody already reviewed that one.');
      await this.approveChurch(waiting, job.member);
    }
    const { fields, was } = changes(church, job.typed);
    if (!Object.keys(fields).length) return this.say(job, 'Edit church', waiting ? `*${plain(church.fields.name)}* is on the map.` : 'Nothing was different, so nothing changed.', true);

    try {
      // What was on a church that only now joined the map may have been tidied up on the way in.
      const r = await this.hmc.edit(church.id, fields, waiting ? undefined : was);
      await this.changed(job.member, { what: 'edit', church: r.church, was: r.before, now: r.after, note: r.note });
      if (!r.errors.length) {
        await this.say(job, 'Edit church', `Saved. *${plain(r.church.fields.name)}* is updated on the map.${r.note ? `\n${plain(r.note)}` : ''}`, true);
      } else {
        const missed = r.errors.map((e) => `${posts.FIELD[e.field] ?? e.field}: ${e.error}`).join('\n');
        if (!(await this.fill(job.viewId, r.church, job.place, job.typed, `The rest is saved, but not this:\n${missed}`))) await this.slack.whisper(privately(job.place), `Not saved. ${plain(missed)}`);
      }
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const now = await this.hmc.church(church.id);
      const why = error.status === 409 ? 'Somebody changed this church while you were editing. Your words are still here: check them, then save again.' : error.message;
      if (!(await this.fill(job.viewId, now, job.place, job.typed, why))) await this.slack.whisper(privately(job.place), `Nothing was saved. ${plain(why)}`);
    }
    if (waiting && job.place.whisper) await this.slack.whisper(job.place, this.next(waiting.key, '✓ Added'));
  }

  private async add(job: Extract<ReviewJob, { step: 'add' }>): Promise<void> {
    const t = job.typed;
    const { street, pin: typedPin, ...rest } = t;
    const again = async (error: string) => {
      const shown = await this.slack.updateView(job.viewId, posts.churchForm({ place: job.place }, t, { adding: true, error }));
      if (!shown) await this.slack.whisper(privately(job.place), `${plain(t.name)} wasn't added. ${plain(error)}`);
    };
    try {
      const r = await this.hmc.add({ ...rest, address: street, ...pin(typedPin ?? ''), ...(job.anyway ? { confirmAdd: true } : {}) });
      if (r.similar) {
        if (job.anyway) return await again('This church is already on the map, in the same place.');
        this.store.setForm(job.viewId, t);
        const shown = await this.slack.updateView(job.viewId, posts.similarForm({ place: job.place }, t.name, r.similar, this.env));
        if (!shown) await this.slack.whisper(privately(job.place), posts.found(t.name, r.similar));
        return;
      }
      const church = r.church!;
      await this.changed(job.member, { what: 'add', church });
      await this.say(job, 'Add a church', `*${plain(church.fields.name)}* is on the map: <${posts.churchUrl(this.env, church)}|open it>.`, true);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      await again(error.message);
    }
  }

  private async fix(job: Extract<ReviewJob, { step: 'fix' }>): Promise<void> {
    const item = this.store.item(job.item);
    const title = 'Edit, then approve';
    if (!item?.open) return this.say(job, title, 'Somebody already reviewed that one.');
    const e: MapEdit = item.data;
    const { street, city, postcode, value } = job.typed;
    const a = address(e.proposedValue);
    // The proposal's own pin only holds for the address it came with.
    const same = a.address === street && a.city === city;
    const fixed = ADDRESS.includes(e.field)
      ? JSON.stringify({ address: street, city, state: a.state || e.churchState, postcode, ...(same && a.lat != null ? { lat: a.lat, lng: a.lng } : {}) })
      : value;
    try {
      await this.approveEdit(item, job.member, fixed);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.status === 409 || error.status === 404) {
        await this.look(Date.now());
        return this.say(job, title, 'That one changed since, so nothing was approved. Open it again to see it as it stands now.');
      }
      const shown = await this.slack.updateView(job.viewId, posts.fixForm({ place: job.place, item: item.key }, e, job.typed, error.message));
      if (!shown) await this.slack.whisper(privately(job.place), failure(error));
      return;
    }
    const name = plain(e.churchName || e.churchId);
    await this.say(job, title, `Approved. *${name}* is updated on the map.`, true);
    if (job.place.whisper) await this.slack.whisper(job.place, this.next(item.key, `✓ Approved: ${name}`));
  }

  /** In the form's window; to the person, when they closed it and there's something they need to hear. */
  private async say(job: { viewId: string; place: Place }, title: string, words: string, done = false): Promise<void> {
    if (!(await this.slack.updateView(job.viewId, posts.notice(title, words, done))) && !done) await this.slack.whisper(privately(job.place), words);
  }

  // ── Deciding ──

  private async approveEdit(item: ItemRow, member: Member, value?: string): Promise<void> {
    await this.desk.decide(item.key, member, value === undefined ? 'Approved' : 'Edited and approved', async () => {
      const e: MapEdit = item.data;
      const r = await this.hmc.decideEdit(e, true, value);
      // One that visitors already put on the map was there before we looked; its old value came with it.
      const before = e.alreadyApplied ? (e.currentValue ?? '') : r.before;
      const undo = r.hidden ? { restore: true } : typeof before === 'string' && typeof r.after === 'string' ? { was: { [e.field]: before }, now: { [e.field]: r.after } } : undefined;
      this.store.setItem(item.key, { data: { ...e, ...(value === undefined ? {} : { proposedValue: value }), undo } });
    });
  }

  private approveChurch(item: ItemRow, member: Member): Promise<void> {
    return this.desk.decide(item.key, member, 'Approved', async () => {
      await this.hmc.decideChurch(item.ref, true);
      this.store.setItem(item.key, { data: { ...item.data, undo: { hide: true } } });
    });
  }

  private reject(item: ItemRow, member: Member): Promise<void> {
    return this.desk.decide(item.key, member, 'Rejected', async () => {
      if (item.kind === 'map_edit') await this.hmc.decideEdit(item.data, false);
      else await this.hmc.decideChurch(item.ref, false);
      this.store.setItem(item.key, { data: { ...item.data, rejected: true } });
    });
  }

  /** A reviewer's own change, posted where the team sees it, with a way back. */
  private async changed(member: Member, c: { what: posts.MapChange['what']; church: ChurchOnMap; was?: MapFields; now?: MapFields; reason?: string; note?: string }): Promise<void> {
    const { id, state, country, shortId, fields } = c.church;
    const data: posts.MapChange = { ...c, by: member.name, church: { id, state, country, shortId, name: fields.name, city: address(fields.address).city ?? '' } };
    await this.desk.show(this.store.putItem(`map_change:${crypto.randomUUID()}`, 'map_change', id, data, Date.now()));
  }

  async press(action: string, value: string, place: Place, member: Member): Promise<void> {
    if (action === 'map.next') return this.slack.whisper(place, this.next(value));
    // These name a church, not something waiting.
    if (action === 'map.show') return this.desk.act(place, async () => this.slack.whisper(privately(place), posts.churchCard(await this.hmc.church(value), this.env)));
    if (action === 'map.history') return this.desk.act(place, async () => this.slack.whisper(privately(place), posts.history(await this.hmc.history(value))));
    if (action === 'map.restore') {
      return this.desk.act(place, async () => {
        await this.hmc.restore(value);
        const church = await this.hmc.church(value);
        await this.slack.post(this.channel, `:leftwards_arrow_with_hook: ${plain(member.name)} put *${plain(church.fields.name)}* back on the map`);
        await this.slack.whisper(place, posts.churchCard(church, this.env, '✓ Back on the map'));
      });
    }

    const item = this.store.item(value);
    if (!item) return this.slack.whisper(privately(place), "HQ doesn't know that one any more.");
    const e: MapEdit = item.data;

    switch (action) {
      case 'map.check':
        return this.desk.act(place, async () => this.slack.whisper(privately(place), posts.evidence(await this.hmc.evidence(e), e.churchName || e.churchId)));
      case 'map.compare':
        return this.desk.act(place, async () => {
          const [reported, other] = await Promise.all([this.hmc.church(e.churchId), this.hmc.church(e.proposedValue)]);
          await this.slack.whisper(privately(place), posts.both(reported, other, this.env));
        });
      case 'map.undo':
        return this.desk.act(place, () => this.undo(item, member));
      case 'map.apply':
        return this.desk.act(place, () => this.applyAfterAll(item, member));
      case 'map.approve':
      case 'map.reject': {
        const yes = action === 'map.approve';
        const walking = place.whisper;
        if (!item.open) return walking ? this.slack.whisper(place, this.next(item.key, 'Somebody already reviewed that one.')) : this.desk.redraw(item);
        return this.desk.act(
          place,
          async () => {
            await (!yes ? this.reject(item, member) : item.kind === 'map_edit' ? this.approveEdit(item, member) : this.approveChurch(item, member));
            if (walking) await this.slack.whisper(place, this.next(item.key, `${yes ? '✓ Approved' : 'Rejected'}: ${plain(item.data.churchName ?? item.data.name ?? '')}`));
          },
          async (error) => {
            // Changed or handled since we last looked: read the queue again rather than decide on something old.
            if (error.status !== 409 && error.status !== 404) return false;
            await this.look(Date.now());
            const now = this.store.item(item.key);
            if (now) await this.desk.redraw(now);
            const said = now?.open ? 'That one changed since. Here it is as it stands now.' : 'Somebody already reviewed that one.';
            if (walking && now?.open) {
              const post = posts.mapPost(now, this.env, true);
              await this.slack.whisper(place, { text: post.text, blocks: [context(said), ...post.blocks] });
            } else await this.slack.whisper(place, walking ? this.next(item.key, said) : said);
            return true;
          },
        );
      }
    }
  }

  private async undo(item: ItemRow, member: Member): Promise<void> {
    const own = item.kind === 'map_change';
    const undo = own
      ? { edit: { was: item.data.was, now: item.data.now }, add: { hide: true }, hide: { restore: true } }[item.data.what as posts.MapChange['what']]
      : item.data.undo;
    if (!undo || (own && !item.open) || !this.store.once(`deciding:${item.key}`)) return this.desk.redraw(item);
    try {
      if (undo.restore) await this.hmc.restore(item.ref);
      else if (undo.hide) await this.hmc.hide(item.ref, 'addedByMistake');
      else await this.hmc.edit(item.ref, undo.was, undo.now);
      await this.desk.redraw(this.store.setItem(item.key, { open: false, note: `Undone by ${member.name}`, data: { ...item.data, undo: undefined } }));
    } catch (error) {
      if (error instanceof AppError && error.status === 409 && undo.was) throw new AppError('This church was edited again since. Open its details to change it', 409);
      throw error;
    } finally {
      this.store.forget(`deciding:${item.key}`);
    }
  }

  private async applyAfterAll(item: ItemRow, member: Member): Promise<void> {
    const e: MapEdit = item.data;
    if (item.open || !e.rejected || !this.store.once(`deciding:${item.key}`)) return this.desk.redraw(item);
    try {
      let undo: MapEdit['undo'] = { restore: true };
      if (posts.REMOVES.has(e.field)) await this.hmc.hide(e.churchId, e.field);
      else {
        const r = await this.hmc.edit(e.churchId, { [e.field]: e.proposedValue });
        undo = { was: r.before, now: r.after };
      }
      await this.desk.redraw(this.store.setItem(item.key, { note: `Approved after all by ${member.name}`, data: { ...e, rejected: undefined, undo } }));
    } finally {
      this.store.forget(`deciding:${item.key}`);
    }
  }
}

/** What a visitor proposes, as the form's boxes hold it. */
function proposal(e: MapEdit): MapFields {
  if (!ADDRESS.includes(e.field)) return { value: posts.mapValue(e.proposedValue) };
  const a = address(e.proposedValue);
  return { street: a.address ?? '', city: a.city ?? '', postcode: a.postcode ?? '' };
}

/** A church that waits to join the map, in the shape of one that's on it. */
function asListing(c: any): ChurchOnMap {
  const fields = Object.fromEntries(PLAIN_FIELDS.map((f) => [f, Array.isArray(c[f]) ? c[f].join(', ') : String(c[f] ?? '')]));
  return {
    id: c.id, shortId: c.shortId ?? '', country: c.country ?? 'US', state: c.state ?? '', lat: c.lat, lng: c.lng,
    fields: { ...fields, address: JSON.stringify({ address: c.address ?? '', city: c.city ?? '', state: c.state ?? '', postcode: c.postcode ?? '', lat: c.lat, lng: c.lng }) },
  };
}
