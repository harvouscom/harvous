import type { ChurchOnMap, Evidence, HiddenChurch, History, MapEdit, MapFields, MovedChurch, NewChurch, Similar } from './apps';
import { actions, button, context, date, input, link, modal, PRODUCT, section } from './posts';
import type { ItemRow } from './store';
import type { Block, Env, Place, SlackMessage } from './types';
import { clip, oneLine, plain } from './words';

/** How Here's My Church looks in Slack: what waits for review, a church's card, and the forms that change one. */

const line = (parts: (string | number | null | undefined | false)[], by = ' · ') => parts.filter(Boolean).join(by);

export const FIELD: Record<string, string> = {
  name: 'Name', website: 'Website', address: 'Address', attendance: 'Attendance', denomination: 'Denomination', serviceTimes: 'Service times',
  languages: 'Languages', ministries: 'Ministries', pastorName: 'Pastor', phone: 'Phone', email: 'Email', homeCampusId: 'Main campus',
  reportClosed: 'Closed, or doesn’t exist', reportDuplicate: 'Duplicate of another church', reportOutOfScope: 'Out of scope', reportRelocated: 'Moved',
  addedByMistake: 'Added by mistake',
};
const ENGINE: Record<string, string> = { approve: 'approve', reject: 'reject', hide: 'hide it', wait: 'wait', escalate: 'ask a person' };
/** Approving one of these takes the church off the map. It can be put back. */
export const REMOVES = new Set(['reportClosed', 'reportDuplicate', 'reportOutOfScope']);

export function mapValue(value: unknown): string {
  const text = Array.isArray(value) ? value.join(', ') : String(value ?? '');
  if (text.trim().startsWith('{')) {
    try {
      const a = JSON.parse(text);
      return [a.address, a.city, a.state, a.postcode].filter(Boolean).join(', ') || text;
    } catch {
      // Not an address after all: show it as it came.
    }
  }
  return text;
}

export const churchUrl = (env: Env, c: { country?: string; state?: string; shortId?: string }) =>
  c.shortId && c.state && c.country ? `${env.HMC_SITE}/${c.country}/${c.state}/${c.shortId}` : env.HMC_SITE;

const stands = (item: ItemRow) => (item.open ? 'Waiting for review' : plain(item.note ?? 'Reviewed on the site'));
const TAKE_OFF = (name: string) => ({ title: 'Take it off the map?', text: `${name} disappears from the map. You can put it back.`, yes: 'Take off map' });

// ── What waits for review ──

function newChurch(item: ItemRow, env: Env, walking: boolean): SlackMessage {
  const c: NewChurch = item.data;
  return {
    text: `New church on the map: ${plain(c.name)}`,
    blocks: [
      section(
        line(
          [
            `:round_pushpin: *${plain(c.name)}*, a new church for the map`,
            plain(line([c.address, c.city, c.state], ', ')),
            plain(line([c.denomination, c.serviceTimes && clip(mapValue(c.serviceTimes), 300)])),
            plain(line([c.phone, c.website])),
          ],
          '\n',
        ),
      ),
      context(line([PRODUCT.hmc, stands(item)])),
      actions(
        item.open && button('Add to map', 'map.approve', item.key, { primary: true }),
        item.open && button('Fix first', 'map.fix', item.key),
        item.open && button('Reject', 'map.reject', item.key, { confirm: { title: 'Reject this church?', text: 'It won’t go on the map, and this can’t be undone here.', yes: 'Reject church' } }),
        walking && button('Skip', 'map.next', item.key),
        !item.open && item.data.undo && button('Undo', 'map.undo', item.key),
        item.open ? link('Open review', `${env.HMC_SITE}/review`) : button('Church details', 'map.show', c.id),
      ),
    ],
  };
}

function edit(item: ItemRow, walking: boolean): SlackMessage {
  const e: MapEdit = item.data;
  const field = FIELD[e.field] ?? e.field;
  const moved = e.field === 'reportRelocated';
  const report = e.field.startsWith('report');
  const removes = REMOVES.has(e.field);
  const name = e.churchName || e.churchId;
  const proposed = clip(mapValue(e.proposedValue), 1200);
  const current = clip(mapValue(e.currentValue), 600);
  const others = (e.submissions ?? []).filter((s) => s.value !== e.proposedValue).map((s) => clip(mapValue(s.value), 150));
  const said = removes && !/^(true|1|yes|closed|out_of_scope)$/i.test(proposed) && e.field !== 'reportDuplicate' ? oneLine(proposed) : '';
  const why = e.engine?.reasons?.[0]?.detail;
  return {
    text: `Map edit: ${plain(name)}, ${field}`,
    blocks: [
      section(
        line(
          [
            `${report ? ':triangular_flag_on_post:' : ':pencil2:'} *${plain(name)}*${e.churchCity ? `, ${plain(line([e.churchCity, e.churchState], ', '))}` : ''}`,
            removes ? `Reported: *${field}*` : `*${field}*`,
            !removes && (current ? `Now: ${plain(current)}` : 'Now: nothing'),
            !removes && `${moved ? 'New address' : 'Change to'}: *${plain(oneLine(proposed))}*`,
            others.length > 0 && !removes && `Others said: ${plain(others.join(' / '))}`,
            said && `> ${plain(said)}`,
          ],
          '\n',
        ),
      ),
      context(
        line([
          PRODUCT.hmc,
          stands(item),
          item.open && e.alreadyApplied && 'Already on the map',
          e.votes && e.votes > 1 && `${e.votes} people said so`,
          e.clients?.length && `Sent with ${plain(e.clients.join(', '))}`,
          item.open && e.engine?.outcome && ENGINE[e.engine.outcome] && `The checker would ${ENGINE[e.engine.outcome]}${why ? `: ${plain(clip(why, 300))}` : ''}`,
        ]),
      ),
      actions(
        item.open && button(removes ? 'Take off map' : 'Approve edit', 'map.approve', item.key, { primary: true, confirm: removes ? TAKE_OFF(name) : undefined }),
        item.open && !removes && button('Edit first', 'map.fix', item.key),
        item.open && button('Reject', 'map.reject', item.key),
        item.open && ['phone', 'serviceTimes'].includes(e.field) && button('Check their website', 'map.check', item.key),
        item.open && e.field === 'reportDuplicate' && button('Compare the two', 'map.compare', item.key),
        walking && button('Skip', 'map.next', item.key),
        !item.open && e.undo && button('Undo', 'map.undo', item.key),
        !item.open && e.rejected && !moved && button(removes ? 'Take off map after all' : 'Approve after all', 'map.apply', item.key, { confirm: removes ? TAKE_OFF(name) : undefined }),
        button('Church details', 'map.show', e.churchId),
      ),
    ],
  };
}

/** The old spot of a church that moved: is another church there now? */
function movedFrom(item: ItemRow, walking: boolean): SlackMessage {
  const c: MovedChurch = item.data;
  return {
    text: `Old address to check: ${plain(c.name)}`,
    blocks: [
      section(`:truck: *${plain(c.name)}* moved away from here\n${plain(line([c.address, c.city, c.state], ', '))}\nIf another church meets here now, put its details in. If not, take this pin off the map.`),
      context(line([PRODUCT.hmc, item.open ? 'Waiting for an update' : stands(item)])),
      actions(
        item.open && button('Edit church', 'map.edit', c.churchId, { primary: true }),
        item.open && button('Take off map', 'map.hide', hideValue(c.churchId, c.name)),
        walking && button('Skip', 'map.next', item.key),
        button('Church details', 'map.show', c.churchId),
      ),
    ],
  };
}

/** What a reviewer changed from Slack themselves, kept in the channel with a way back. */
export interface MapChange {
  what: 'edit' | 'add' | 'hide';
  church: { id: string; name: string; city: string; state: string; country: string; shortId: string };
  by: string;
  was?: MapFields;
  now?: MapFields;
  reason?: string;
  note?: string;
}

function change(item: ItemRow, env: Env): SlackMessage {
  const c: MapChange = item.data;
  const name = `*${plain(c.church.name)}*${c.church.city ? `, ${plain(line([c.church.city, c.church.state], ', '))}` : ''}`;
  const head = { edit: `:pencil2: ${plain(c.by)} edited ${name}`, add: `:round_pushpin: ${plain(c.by)} added ${name}`, hide: `:no_entry_sign: ${plain(c.by)} took ${name} off the map` }[c.what];
  const rows = Object.keys(c.now ?? {}).map((f) => `${FIELD[f] ?? f}: ${plain(clip(oneLine(mapValue(c.was?.[f])), 250)) || 'nothing'} → *${plain(clip(oneLine(mapValue(c.now?.[f])), 250)) || 'nothing'}*`);
  return {
    text: `${plain(c.by)} ${{ edit: 'edited', add: 'added', hide: 'took off the map:' }[c.what]} ${plain(c.church.name)}`,
    blocks: [
      section(clip(line([head, ...rows, c.reason && `Reason: ${FIELD[c.reason] ?? plain(c.reason)}`], '\n'), 2900)),
      ...(c.note ? [context(plain(c.note))] : []),
      context(line([PRODUCT.hmc, item.open ? '✓ Done' : plain(item.note ?? '')])),
      actions(
        item.open && button(c.what === 'hide' ? 'Put back' : 'Undo', 'map.undo', item.key),
        button('Church details', 'map.show', c.church.id),
        c.what !== 'hide' && link('Open church', churchUrl(env, c.church)),
      ),
    ],
  };
}

export function mapPost(item: ItemRow, env: Env, walking = false): SlackMessage {
  if (item.kind === 'map_church') return newChurch(item, env, walking);
  if (item.kind === 'map_moved') return movedFrom(item, walking);
  if (item.kind === 'map_change') return change(item, env);
  return edit(item, walking);
}

/** A queue entry in one line, for lists. */
export function mapLine(item: ItemRow): string {
  const d = item.data;
  if (item.kind === 'map_change') return `*${plain(d.church.name)}* ${d.what === 'add' ? 'added' : d.what === 'hide' ? 'taken off the map' : 'edited'} by ${plain(d.by)}`;
  return `*${plain(d.churchName ?? d.name ?? d.churchId)}*, ${item.kind === 'map_church' ? 'new church' : item.kind === 'map_moved' ? 'old address' : (FIELD[d.field] ?? d.field).toLowerCase()}`;
}

// ── Looking a church up ──

export function churchCard(c: ChurchOnMap, env: Env, said?: string): SlackMessage {
  const f = c.fields;
  const row = (name: string) => `*${FIELD[name]}:* ${plain(clip(oneLine(mapValue(f[name])), 400)) || '_none_'}`;
  const notes = [
    c.hidden && `Off the map: ${FIELD[c.hidden] ?? plain(c.hidden)}`,
    c.claimed && 'Claimed by the church, which can edit it too',
    c.listingStatus === 'pending_reverify' && 'The church that was here moved',
    c.lastVerified && `Last checked ${date(c.lastVerified)}`,
  ];
  return {
    text: plain(f.name),
    blocks: [
      ...(said ? [context(said)] : []),
      section(`*${plain(f.name)}*\n${plain(mapValue(f.address)) || '_No address_'}`),
      section(clip(['denomination', 'serviceTimes', 'phone', 'website', 'email', 'pastorName', 'languages', 'ministries', 'attendance'].map(row).join('\n'), 2900)),
      context(line([PRODUCT.hmc, ...notes])),
      actions(
        c.hidden ? button('Put back', 'map.restore', c.id, { primary: true }) : button('Edit church', 'map.edit', c.id, { primary: true }),
        !c.hidden && button('Take off map', 'map.hide', hideValue(c.id, f.name)),
        button('History', 'map.history', c.id),
        !c.hidden && link('Open church', churchUrl(env, c)),
        link('Check the pin', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${f.name}, ${mapValue(f.address)}`)}`),
      ),
    ],
  };
}

export function both(reported: ChurchOnMap, other: ChurchOnMap, env: Env): SlackMessage {
  const a = churchCard(reported, env, 'Reported as the duplicate. Approving takes this one off the map:');
  const b = churchCard(other, env, 'Said to be the same church, and stays:');
  return { text: 'Two churches side by side', blocks: [...a.blocks, { type: 'divider' }, ...b.blocks] };
}

export function found(words: string, churches: Similar[]): SlackMessage {
  return {
    text: `Churches like ${plain(words)}`,
    blocks: [
      section(`*On the map: ${plain(clip(words, 80))}*`),
      ...churches.map((c) => ({
        ...section(`*${plain(c.name)}*\n${plain(line([c.address, c.city, c.state], ', '))}${c.denomination && c.denomination !== 'Unknown' ? ` · ${plain(c.denomination)}` : ''}`),
        accessory: button('Details', 'map.show', c.id),
      })),
      actions(button('Add a church', 'map.add', clip(words, 120))),
    ],
  };
}

export function offTheMap(hidden: HiddenChurch[]): SlackMessage {
  return {
    text: 'Taken off the map',
    blocks: [
      section('*Taken off the map*, newest first'),
      ...hidden.slice(0, 15).map((c) => ({
        ...section(`*${plain(c.name)}*, ${plain(line([c.city, c.state], ', '))}\n${FIELD[c.reason] ?? plain(c.reason)} · ${date(c.hiddenAt)}`),
        accessory: button('Put back', 'map.restore', c.churchId),
      })),
      ...(hidden.length > 15 ? [context(`And ${hidden.length - 15} more.`)] : []),
    ],
  };
}

const DID: Record<string, string> = {
  church_added: 'Added', church_approved: 'Approved', church_rejected: 'Rejected', church_removed: 'Taken off the map', church_relocated: 'Moved', suggestion_rejected: 'Edit rejected',
};
export function history(entries: History[]): SlackMessage | string {
  if (!entries.length) return 'No changes are recorded for this church.';
  const who: Record<string, string> = { moderator: 'a reviewer', ip: 'a visitor', church: 'the church', system: 'the checker' };
  const show = (v: unknown) => plain(clip(oneLine(mapValue(v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v)), 120)) || 'nothing';
  const rows = entries.slice(0, 15).map((e) => {
    const what = e.action === 'field_updated' ? `${FIELD[e.field ?? ''] ?? plain(e.field ?? '')}: ${show(e.old_value)} → ${show(e.new_value)}` : line([DID[e.action] ?? plain(e.action), e.field && (FIELD[e.field] ?? plain(e.field))], ', ');
    return `• ${date(e.created_at)}, ${who[e.actor_type ?? ''] ?? 'someone'}: ${what}`;
  });
  return { text: 'History', blocks: [section(`*What changed here*\n${clip(rows.join('\n'), 2900)}`)] };
}

const VERDICT: Record<string, string> = { supported: ':white_check_mark: Their website backs this up', contradicted: ':x: Their website says something else', insufficient_evidence: ':grey_question: Their website doesn’t settle it' };
export function evidence(e: Evidence, name: string): SlackMessage {
  return {
    text: 'What their website says',
    blocks: [
      section(line([`*${VERDICT[e.verdict] ?? 'Checked'}* (${plain(name)})`, plain(e.reason), e.quote && `> ${plain(oneLine(e.quote))}`], '\n')),
      context('Read by AI, so look before you decide.'),
      ...(e.sourceUrl ? [actions(link('Open their website', e.sourceUrl))] : []),
    ],
  };
}

export function mapMenu(waiting: number, mail: number | null): SlackMessage {
  return {
    text: "Here's My Church",
    blocks: [
      section(waiting ? `*Here's My Church*\n${waiting} waiting for review.` : "*Here's My Church*\nNothing is waiting for review."),
      actions(
        waiting > 0 && button(`Review (${waiting})`, 'menu.map', 'map', { primary: true }),
        button('Add a church', 'map.add', ''),
        button('Taken off the map', 'menu.hidden', 'map hidden'),
        mail !== null && button('New email', 'menu.email', 'email'),
        mail !== null && button(mail ? `Email threads (${mail})` : 'Email threads', 'menu.mail', 'mail'),
      ),
      context('To find a church and edit it, type its name: `/hq grace church austin`.'),
    ],
  };
}

// ── Forms ──

/** A church's name rides along, so the form that takes it off the map can say which one. */
export const hideValue = (id: string, name: string) => JSON.stringify([id, clip(name, 200)]);

export interface FormMeta {
  place: Place;
  church?: string;
  item?: string;
  name?: string;
}

const text = (id: string, label: string, value: string | undefined, opts: { max?: number; lines?: boolean; hint?: string; needed?: boolean; like?: string } = {}): Block => ({
  ...input(
    id,
    label,
    {
      type: 'plain_text_input',
      // What's on the map already may be longer than we'd take now. Cut here, it would be saved cut.
      max_length: Math.min(3000, Math.max(opts.max ?? 500, value?.length ?? 0)),
      ...(opts.lines ? { multiline: true } : {}),
      ...(value ? { initial_value: value.slice(0, 3000) } : {}),
      ...(opts.like ? { placeholder: { type: 'plain_text', text: opts.like } } : {}),
    },
    !opts.needed,
  ),
  ...(opts.hint ? { hint: { type: 'plain_text', text: opts.hint } } : {}),
});

const place = (v: MapFields): Block[] => [
  text('street', 'Street address', v.street, { max: 200, needed: true }),
  text('city', 'City', v.city, { max: 80, needed: true }),
  text('postcode', 'Postcode', v.postcode, { max: 20 }),
];
const wrong = (error?: string): Block[] => (error ? [section(`:warning: ${plain(error)}`)] : []);

/** Every detail of a church. `v` is what the boxes hold; the same form adds one when there is no church yet. */
export function churchForm(meta: FormMeta, v: MapFields, opts: { adding?: boolean; fixing?: boolean; where?: string; error?: string } = {}) {
  return modal(opts.adding ? 'map_add' : 'map_edit', opts.adding ? 'Add a church' : opts.fixing ? 'Fix this church' : 'Edit church', opts.adding || opts.fixing ? 'Add to map' : 'Save changes', meta, [
    ...wrong(opts.error),
    text('name', 'Name', v.name, { max: 120, needed: true }),
    ...place(v),
    ...(opts.adding ? [text('state', 'State or region', v.state, { max: 20, needed: true, like: 'TX' })] : []),
    text('pin', 'Pin', v.pin, {
      max: 60,
      hint: `${opts.adding ? 'Leave empty to place it from the address.' : 'Moves by itself when the address changes.'} Or paste latitude, longitude from Google Maps.`,
    }),
    text('denomination', 'Denomination', v.denomination, { max: 80 }),
    text('serviceTimes', 'Service times', v.serviceTimes, { lines: true, like: 'Sunday 9:00 AM, 11:00 AM' }),
    text('phone', 'Phone', v.phone, { max: 40 }),
    text('website', 'Website', v.website, { max: 300 }),
    text('email', 'Email', v.email, { max: 254 }),
    text('pastorName', 'Pastor', v.pastorName, { max: 120 }),
    text('languages', 'Languages', v.languages, { hint: 'Separate them with commas.' }),
    text('ministries', 'Ministries', v.ministries, { lines: true, hint: 'Separate them with commas.' }),
    text('attendance', 'Attendance', v.attendance, { max: 10, hint: 'How many people on a usual week. Often an estimate.' }),
    ...(opts.where ? [context(plain(opts.where))] : []),
  ]);
}

/** One proposed value, to correct before it's approved. */
export function fixForm(meta: FormMeta, e: MapEdit, v: MapFields, error?: string) {
  const field = FIELD[e.field] ?? e.field;
  return modal('map_fix', 'Edit, then approve', 'Approve edit', meta, [
    ...wrong(error),
    section(line([`*${plain(e.churchName || e.churchId)}*`, `${field} now: ${plain(clip(mapValue(e.currentValue), 600)) || 'nothing'}`], '\n')),
    ...(['address', 'reportRelocated'].includes(e.field) ? place(v) : [text('value', field, v.value, { needed: true, lines: ['serviceTimes', 'ministries'].includes(e.field) })]),
  ]);
}

export function hideForm(meta: FormMeta) {
  const options = ['reportClosed', 'reportDuplicate', 'reportOutOfScope', 'addedByMistake'].map((value) => ({ text: { type: 'plain_text', text: FIELD[value] }, value }));
  return modal('map_hide', 'Take off the map', 'Take off map', meta, [
    section(`*${plain(meta.name ?? 'This church')}* disappears from the map. You can put it back.`),
    input('reason', 'Why', { type: 'static_select', options }),
  ]);
}

export function similarForm(meta: FormMeta, name: string, similar: Similar[], env: Env) {
  return modal('map_add_anyway', 'Already on the map?', 'Add anyway', meta, [
    section(`These look like *${plain(name)}*. Nothing has been added yet.`),
    ...similar.slice(0, 5).map((c) => ({
      ...section(`*${plain(c.name)}*\n${plain(line([c.address, c.city, c.state], ', '))}${c.reasons?.length ? `\n${plain(c.reasons.join(', '))}` : ''}`),
      ...(c.shortId && c.country ? { accessory: link('Open church', churchUrl(env, c)) } : {}),
    })),
  ]);
}

/** A form's window while it waits, and once it's done. */
export const notice = (title: string, words: string, done = false) => ({
  type: 'modal', title: { type: 'plain_text', text: title }, close: { type: 'plain_text', text: done ? 'Done' : 'Close' }, blocks: [section(words)],
});
