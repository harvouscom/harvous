import type { ChurchRequest, Problem, Ticket } from './apps';
import { mapLine, mapPost } from './mapposts';
import type { ItemKind, ItemRow, ThreadRow } from './store';
import type { Block, Env, InboundMail, Member, Product, SlackMessage } from './types';
import { clip, oneLine, plain } from './words';

/**
 * What HQ says in Slack: one post per email thread, ticket, church request and map edit, with
 * its buttons, and the answers to /hq. Built from the record each time, so a press or a change
 * made in an admin page redraws the same post with what's true now. Everything a person typed
 * goes through `plain`.
 */

export const PRODUCT: Record<Product, string> = { harvous: 'Harvous', hmc: "Here's My Church" };

const REPLY_HOW = 'Reply in this thread to answer by email, or start with `note:` to keep it here';

export const section = (text: string): Block => ({ type: 'section', text: { type: 'mrkdwn', text: clip(text, 3000) } });
export const context = (text: string): Block => ({ type: 'context', elements: [{ type: 'mrkdwn', text: clip(text, 3000) }] });
export const actions = (...elements: (Block | null | false | '' | undefined)[]): Block => ({ type: 'actions', elements: elements.filter(Boolean) });

interface Confirm {
  title: string;
  text: string;
  yes: string;
}
export const button = (label: string, action: string, value: string, opts: { primary?: boolean; confirm?: Confirm } = {}): Block => ({
  type: 'button',
  text: { type: 'plain_text', text: label },
  action_id: action,
  value,
  ...(opts.primary ? { style: 'primary' } : {}),
  ...(opts.confirm
    ? {
        confirm: {
          title: { type: 'plain_text', text: opts.confirm.title },
          text: { type: 'plain_text', text: clip(opts.confirm.text, 300) },
          confirm: { type: 'plain_text', text: opts.confirm.yes },
          deny: { type: 'plain_text', text: 'Cancel' },
        },
      }
    : {}),
});
export const link = (label: string, url: string): Block => ({
  type: 'button',
  text: { type: 'plain_text', text: label },
  url,
  action_id: `link.${label.toLowerCase().replace(/\W+/g, '_')}`,
});

/** Slack's own date token: each person sees it in their own time zone. */
export const date = (at: number | string): string => {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  return Number.isFinite(ms) ? `<!date^${Math.floor(ms / 1000)}^{date_short_pretty} at {time}|${new Date(ms).toUTCString()}>` : 'an unknown date';
};

/** A stranger's words, quoted. Cut after escaping, since escaping makes them longer. */
export function quote(text: string, max = 2900): Block {
  const escaped = plain(text.trim()).split('\n').map((l) => `> ${l}`).join('\n');
  // Never end inside an escape, which would show as a stray "&am".
  return section(escaped.length > max ? `${escaped.slice(0, max - 1).replace(/&\w{0,3}$/, '')}…` : escaped);
}
const line = (parts: (string | number | null | undefined | false)[], by = ' · ') => parts.filter(Boolean).join(by);

// ── Mail ──

const who = (from: { name: string; email: string }) => (from.name ? `*${plain(from.name)}* (${plain(from.email)})` : `*${plain(from.email)}*`);
export const mailSummary = (m: InboundMail) => `${plain(m.from.name || m.from.email)}: ${plain(clip(oneLine(m.subject) || '(No subject)', 140))}`;
const mailBody = (body: string, max?: number): Block => (body ? quote(body, max) : context("_No words, only what's attached._"));

export function firstMail(m: InboundMail, mailbox: string, product: Product, note: string | null): SlackMessage {
  return {
    text: mailSummary(m),
    blocks: [
      section(`:envelope: *${plain(clip(oneLine(m.subject) || '(No subject)', 250))}*\nFrom ${who(m.from)}`),
      // A receipt or newsletter is there to be glanced at, not read here.
      mailBody(m.body, m.automatic ? 500 : undefined),
      context(line([PRODUCT[product], note ?? `To ${plain(mailbox)}`, m.automatic && 'Sent automatically', REPLY_HOW])),
    ],
  };
}

export function laterMail(m: InboundMail, withSubject = false): SlackMessage {
  return {
    text: mailSummary(m),
    blocks: [
      section(line([`:envelope: ${who(m.from)} wrote`, withSubject && m.subject && `*${plain(clip(oneLine(m.subject), 250))}*`], '\n')),
      mailBody(m.body),
      ...(m.automatic ? [context('Sent automatically')] : []),
    ],
  };
}

export function writtenMail(member: Member, draft: { from: string; to: string[]; cc: string[]; subject: string; text: string }, product: Product, state: string): SlackMessage {
  return {
    text: `To ${plain(draft.to.join(', '))}: ${plain(clip(draft.subject, 140))}`,
    blocks: [
      section(`:outbox_tray: *${plain(clip(draft.subject, 250))}*\nTo ${plain(clip(draft.to.join(', '), 1000))}${draft.cc.length ? ` · Cc ${plain(clip(draft.cc.join(', '), 1000))}` : ''}`),
      section(draft.text.split('\n').map((l) => `> ${l}`).join('\n')),
      context(line([PRODUCT[product], `From ${plain(draft.from)}, written by ${plain(member.name)}`])),
      context(state),
    ],
  };
}

export const SENT = `✓ Sent · Answers show up in this thread. ${REPLY_HOW}`;

const threadStatus = (t: ThreadRow) =>
  t.status === 'done' ? '✓ Done' : t.status === 'waiting' ? `Waiting on ${plain(t.person_name || t.person_email)}` : 'Open';

/** Where an email thread stands, under its first post. */
export function withThreadState(t: ThreadRow, emails: number): SlackMessage {
  const id = String(t.id);
  return {
    text: t.post.text,
    blocks: [
      ...t.post.blocks,
      context(line([`*${threadStatus(t)}*`, t.status_by && `set by ${plain(t.status_by)}`, `${emails} email${emails === 1 ? '' : 's'}`])),
      actions(
        t.status !== 'done' && button('Mark done', 'mail.done', id, { primary: true }),
        t.status === 'open' && button('Mark waiting', 'mail.waiting', id),
        t.status === 'waiting' && button('Mark open', 'mail.open', id),
        t.status === 'done' && button('Reopen thread', 'mail.open', id),
      ),
    ],
  };
}

// ── Tickets, church requests, map edits ──

/** One item in the admin's Inbox. A closed ticket still opens there; a decided request doesn't. */
const adminItem = (env: Env, key: string) => `${env.HARVOUS_APP}/admin?item=${encodeURIComponent(key)}`;

export const ticketRef = (t: Ticket) => (t.ticketNumber != null ? `#${t.ticketNumber}` : '');

function ticket(item: ItemRow, env: Env): SlackMessage {
  const t: Ticket = item.data;
  const from = t.userName || t.userEmail || 'Someone';
  return {
    text: `Support ticket ${ticketRef(t)} from ${plain(from)}`,
    blocks: [
      section(`:speech_balloon: *Support ticket ${ticketRef(t)}*${t.topic ? ` · ${plain(t.topic)}` : ''}\nFrom ${plain(from)}${t.userEmail && t.userName ? ` (${plain(t.userEmail)})` : ''}`),
      quote(t.message || '(Empty)'),
      context(line(['Harvous', item.open ? `Open since ${date(t.createdAt)}` : '✓ Closed', t.repliedAt && 'Replied', item.note && plain(item.note)])),
      actions(
        t.userEmail && button('Reply by email', 'ticket.reply', item.key, { primary: item.open }),
        item.open ? button('Close ticket', 'ticket.close', item.key) : button('Reopen ticket', 'ticket.open', item.key),
        button('Add note', 'ticket.note', item.key),
        link('Open in admin', adminItem(env, `t:${item.ref}`)),
      ),
    ],
  };
}

const REQUEST_STATE: Record<string, string> = { approved: '✓ Approved', declined: 'Declined', withdrawn: 'Withdrawn by them', pending: 'Waiting' };

function church(item: ItemRow, env: Env): SlackMessage {
  const r: ChurchRequest = item.data;
  const where = line([r.city, r.state, r.country], ', ');
  const person = line([r.applicantName, r.applicantRole], ', ');
  return {
    text: `Church request: ${plain(r.name)}`,
    blocks: [
      section(
        line(
          [
            `:church: *${plain(r.name)}* asked to join${where ? `\n${plain(where)}` : ''}`,
            (person || r.contactEmail) && `From ${plain(person || 'someone')}${r.contactEmail ? ` (${plain(r.contactEmail)})` : ''}`,
            line([r.startWith && `Starts with: ${plain(r.startWith)}`, r.startWhen && plain(r.startWhen), r.sundaySize && `${plain(r.sundaySize)} on a Sunday`]),
            r.interestCount ? `${r.interestCount} already on Harvous picked this church` : null,
          ],
          '\n',
        ),
      ),
      ...(r.notes ? [quote(r.notes, 1500)] : []),
      context(
        line([
          'Harvous',
          r.source === 'site' ? 'From harvous.com' : 'From the app',
          item.open ? (r.applicantUserId ? `Waiting since ${date(r.createdAt)}` : 'No Harvous account yet, so it can’t be approved until they sign in') : (item.note ? plain(item.note) : (REQUEST_STATE[r.status] ?? 'Decided')),
        ]),
      ),
      actions(
        item.open &&
          r.applicantUserId &&
          button('Approve church', 'church.approve', item.key, {
            primary: true,
            confirm: { title: 'Approve this church?', text: `${r.name} gets its own organization and a 30-day pilot, with ${r.applicantName || 'the person who asked'} as its admin.`, yes: 'Approve church' },
          }),
        item.open && !r.applicantUserId && r.contactEmail && button('Email setup link', 'church.setup', item.key, { primary: true }),
        r.contactEmail && button('Email them', 'church.email', item.key),
        item.open && button('Decline', 'church.decline', item.key),
        link('Open in admin', item.open ? adminItem(env, `r:${item.ref}`) : `${env.HARVOUS_APP}/admin/churches`),
      ),
    ],
  };
}

/** One item's post. `walking` is the /hq map answer, which moves to the next one. */
export function itemPost(item: ItemRow, env: Env, walking = false): SlackMessage {
  const draw: Record<ItemKind, () => SlackMessage> = {
    ticket: () => ticket(item, env),
    church: () => church(item, env),
    map_church: () => mapPost(item, env, walking),
    map_edit: () => mapPost(item, env, walking),
    map_moved: () => mapPost(item, env, walking),
    map_change: () => mapPost(item, env, walking),
  };
  return draw[item.kind]();
}

export function itemLine(item: ItemRow): string {
  const d = item.data;
  switch (item.kind) {
    case 'ticket':
      return `:speech_balloon: ${ticketRef(d)} ${plain(d.userName || d.userEmail || 'Someone')}: ${plain(clip(oneLine(d.message ?? ''), 90))}`;
    case 'church':
      return `:church: ${plain(d.name)}${d.applicantName ? `, ${plain(d.applicantName)}` : ''}`;
    default:
      return `:round_pushpin: ${mapLine(item)}`;
  }
}

export const postLink = (channel: string | null, ts: string | null) => (channel && ts ? `https://slack.com/archives/${channel}/p${ts.replace('.', '')}` : null);

/** A list with a "Show" button each, since a list is read to pick one. */
export function itemList(title: string, items: ItemRow[], total: number): SlackMessage {
  return {
    text: title,
    blocks: [
      section(`*${title}*`),
      ...items.slice(0, 15).map((i) => ({ ...section(`${itemLine(i)}${i.open ? '' : ' · ✓'}`), accessory: button('Show', 'item.show', i.key) })),
      ...(total > 15 ? [context(`And ${total - 15} more, newest last.`)] : []),
    ],
  };
}

export function threadList(title: string, threads: ThreadRow[]): SlackMessage {
  return {
    text: title,
    blocks: [
      section(`*${title}*`),
      ...threads.map((t) => {
        const url = postLink(t.channel, t.ts);
        return {
          ...section(`:envelope: ${plain(t.person_name || t.person_email)}: ${plain(clip(t.subject || '(No subject)', 90))}\n${threadStatus(t)} · last email ${date(t.last_at)}`),
          ...(url ? { accessory: link('Go to thread', url) } : {}),
        };
      }),
    ],
  };
}

export function problemList(problems: Problem[], env: Env): SlackMessage {
  const title = problems.length ? `${problems.length} open problem${problems.length === 1 ? '' : 's'} in Harvous this week` : 'No open problems in Harvous this week';
  return {
    text: title,
    blocks: [
      section(`*${title}*`),
      ...problems.slice(0, 8).flatMap((p) => [
        section(`\`${plain(clip(oneLine(p.message).replace(/`/g, "'"), 200))}\`\n${line([`${p.count} time${p.count === 1 ? '' : 's'}`, p.topRoute && plain(p.topRoute), `last ${date(p.lastSeen)}`])}`),
        actions(button('Mark fixed', 'problem.resolved', p.issueSignature), button('Ignore', 'problem.ignored', p.issueSignature)),
      ]),
      actions(link('Open in admin', `${env.HARVOUS_APP}/admin/maintenance`)),
    ],
  };
}

export function numbers(week: any): SlackMessage {
  const n = (v: unknown) => Number(v ?? 0).toLocaleString('en-US');
  const u = week.users ?? {};
  return {
    text: 'Harvous this week',
    blocks: [
      section('*Harvous, last 7 days*'),
      {
        type: 'section',
        fields: [
          `*${n(week.engagement?.activeUsers)}* active people`,
          `*${n(u.signups)}* new accounts`,
          `*${n(week.content?.notesCreated)}* notes written`,
          `*${n(u.total)}* accounts in all`,
          `*${n(u.billingAccounts)}* paying`,
          `*${n(u.grantedAccounts)}* given access`,
        ].map((text) => ({ type: 'mrkdwn', text })),
      },
    ],
  };
}

export function menu(counts: { tickets: number; churches: number; map: number; mail: number }, has: { harvous: boolean; hmc: boolean; mail: boolean }): SlackMessage {
  const label = (text: string, n: number) => (n ? `${text} (${n})` : text);
  return {
    text: 'Harvous HQ',
    blocks: [
      section('*Harvous HQ*\nPick one, or type it after `/hq`.'),
      actions(
        has.mail && button('New email', 'menu.email', 'email', { primary: true }),
        has.mail && button(label('Email threads', counts.mail), 'menu.mail', 'mail'),
        has.harvous && button(label('Tickets', counts.tickets), 'menu.tickets', 'tickets'),
        has.harvous && button(label('Church requests', counts.churches), 'menu.churches', 'churches'),
        has.hmc && button(label('Review the map', counts.map), 'menu.map', 'map'),
        has.harvous && button('Problems', 'menu.problems', 'problems'),
        has.harvous && button('Numbers', 'menu.numbers', 'numbers'),
      ),
      context('`/hq find words` looks through tickets, requests, the map queue and email. `/email name@church.org` starts an email.'),
    ],
  };
}

// ── Forms ──

export const input = (id: string, label: string, element: Block, optional = false): Block => ({
  type: 'input',
  block_id: id,
  optional,
  label: { type: 'plain_text', text: label },
  element: { action_id: 'value', ...element },
});

export const modal = (callback: string, title: string, submit: string, meta: unknown, blocks: Block[]) => ({
  type: 'modal',
  callback_id: callback,
  private_metadata: JSON.stringify(meta),
  title: { type: 'plain_text', text: title },
  submit: { type: 'plain_text', text: submit },
  close: { type: 'plain_text', text: 'Cancel' },
  blocks,
});

export function emailForm(mailboxes: string[], start: { from?: string; to?: string; subject?: string; text?: string; item?: string }) {
  const options = mailboxes.map((m) => ({ text: { type: 'plain_text', text: m }, value: m }));
  const initial = options.find((o) => o.value === start.from) ?? options[0];
  return modal('email', start.item ? 'Email them' : 'New email', 'Send email', { item: start.item }, [
    input('from', 'From', { type: 'static_select', options, initial_option: initial }),
    input('to', 'To', { type: 'plain_text_input', placeholder: { type: 'plain_text', text: 'name@church.org, another@church.org' }, ...(start.to ? { initial_value: start.to } : {}) }),
    input('cc', 'Cc', { type: 'plain_text_input' }, true),
    input('subject', 'Subject', { type: 'plain_text_input', max_length: 250, ...(start.subject ? { initial_value: clip(oneLine(start.subject), 250) } : {}) }),
    // Slack's own editor, so links, bold and lists go out as written.
    input('message', 'Message', {
      type: 'rich_text_input',
      ...(start.text ? { initial_value: { type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: start.text }] }] } } : {}),
    }),
    input('files', 'Files', { type: 'file_input', max_files: 10 }, true),
  ]);
}

export const declineForm = (item: ItemRow) =>
  modal('decline', 'Decline request', 'Decline', { item: item.key }, [
    section(`${plain(item.data.name)} will see that their request was declined, with your note if you write one.`),
    input('note', 'Note to them', { type: 'plain_text_input', multiline: true, max_length: 500 }, true),
  ]);

export const noteForm = (item: ItemRow) =>
  modal('note', 'Add note', 'Add note', { item: item.key }, [
    input('note', 'Note, for the team only', { type: 'plain_text_input', multiline: true, max_length: 2000 }),
  ]);
