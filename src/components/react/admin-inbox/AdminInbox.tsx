/**
 * Harvous HQ's inbox (Derek, 2027-01-01, canvas "What if the admin were its own app?": A).
 * Everything waiting on a person, from every place, in one list, oldest first; the one you pick
 * opens beside it, with what it needs in a footer that never scrolls away. Done items leave.
 *
 * The open item is in the address (`/admin?item=t:fb_1`), so Back works on a phone and a link
 * opens that exact one.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { TicketDetail } from '../AdminSupportPanel';
import { SubmissionCard } from '../../../../spa/src/pages/AdminDiscoverPage';
import { useAdminInbox } from '@/hooks/queries/useAdminInbox';
import { useAdminDiagnosticIssueEvents, useUpdateDiagnosticTriage } from '@/hooks/queries/useAdminDiagnostics';
import { useUpdateSupportTicket } from '@/hooks/queries/useAdminSupport';
import {
  prototypeAdminChurchesRouteTo,
  prototypeAdminFamiliesRouteTo,
  prototypeAdminRouteTo,
  prototypeAdminSupportRouteTo,
} from '@/lib/prototype-path';
import { useRequestDecisions } from '../admin-churches/request-decisions';
import { ATTENTION_LABEL, churchLocation, daysAgo, formatDay, planLabel } from '../admin-churches/church-admin-view';
import HqIcon, { type HqIconName } from '../hq/HqIcon';
import { INBOX_FILTERS, openItem, waitedShort, type InboxFilter, type InboxItem } from './inbox-model';
import '@/styles/admin-usage.css';
import '@/styles/admin-publish.css';
import '@/styles/admin-churches.css';
import '@/styles/admin-inbox.css';

const NARROW = '(max-width: 899px)';

const GLYPH: Record<InboxItem['kind'], HqIconName | null> = {
  request: null,
  church: null,
  billing: 'card',
  support: 'chat',
  discover: 'compass',
  family: 'family',
  problem: 'alert',
};

/** A church wears its initial; everything else, the icon of its kind. */
function Face({ item }: { item: InboxItem }) {
  const glyph = GLYPH[item.kind];
  return (
    <span className="hq-tile" aria-hidden="true">
      {glyph ? <HqIcon name={glyph} /> : item.title.charAt(0).toUpperCase()}
    </span>
  );
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(NARROW).matches));
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW);
    if (!mq) return undefined;
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export default function AdminInbox() {
  const inbox = useAdminInbox();
  const navigate = useNavigate();
  const { item: wanted = null } = useSearch({ strict: false }) as { item?: string };
  const markRead = useUpdateSupportTicket();
  const [filter, setFilter] = useState<InboxFilter>('all');
  const narrow = useNarrow();
  const scroller = useRef<HTMLDivElement | null>(null);

  const shown = filter === 'all' ? inbox.items : inbox.items.filter((item) => item.filter === filter);

  /* Where each item last stood, so the one after it can open once it is done. */
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    shown.forEach((item, index) => seen.current.set(item.key, index));
  });
  const { item: selected, missing } = openItem(shown, wanted, { narrow, seen: seen.current });
  const at = selected ? shown.indexOf(selected) : -1;
  /* A closed ticket is not waiting, but a link to it (from Slack, or Go to) should still open. */
  const closedTicket = missing && !inbox.loading && wanted?.startsWith('t:') ? wanted.slice(2) : null;

  /* On a computer the list stays, so moving through it replaces; on a phone the item is a step in. */
  const open = (key: string | null) =>
    void navigate({ to: prototypeAdminRouteTo(), search: key ? { item: key } : {}, replace: !narrow || !key } as never);

  const unreadTicket = selected?.kind === 'support' && wanted === selected.key && selected.ticket.unread ? selected.ticket.id : null;
  const { mutate: markTicket } = markRead;
  useEffect(() => {
    if (unreadTicket) markTicket({ id: unreadTicket, read: true });
  }, [unreadTicket, markTicket]);

  useEffect(() => {
    scroller.current?.scrollTo?.({ top: 0 });
  }, [selected?.key]);

  const showDetail = Boolean(selected || (missing && !inbox.loading));

  return (
    <div className="admin-inbox" data-open={narrow && showDetail}>
      <section className="admin-inbox__list-wrap" aria-label="Waiting on you">
        <header className="admin-inbox__head">
          <h1 className="hq-page__title">Inbox</h1>
          <Link to={prototypeAdminSupportRouteTo()} className="hq-quiet-link">
            All tickets
          </Link>
        </header>
        <div className="admin-inbox__filters">
          <div className="hq-seg" role="group" aria-label="Show">
            {INBOX_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className="hq-seg__item"
                aria-pressed={filter === f.key}
                data-active={filter === f.key}
                onClick={() => {
                  setFilter(f.key);
                  if (wanted) open(null);
                }}
              >
                {f.label}
                {f.key !== 'all' && inbox.counts[f.key] ? <span className="hq-seg__count">{inbox.counts[f.key]}</span> : null}
              </button>
            ))}
          </div>
        </div>

        {inbox.failed.length ? (
          <p className="admin-inbox__failed" role="alert">
            {inbox.failed.join(', ')} didn’t load, so something may be missing here.
          </p>
        ) : null}

        {shown.length === 0 ? (
          <p className="admin-inbox__empty">
            {inbox.loading ? 'Loading…' : filter === 'all' ? 'Nothing is waiting on you.' : 'Nothing waiting here.'}
          </p>
        ) : (
          <ul className="admin-inbox__list">
            {shown.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  className="admin-inbox__row"
                  data-active={selected?.key === item.key}
                  aria-current={selected?.key === item.key ? 'true' : undefined}
                  onClick={() => open(item.key)}
                >
                  <Face item={item} />
                  <span className="admin-inbox__row-main">
                    <span className="admin-inbox__row-title">
                      {item.kind === 'support' && item.ticket.unread ? (
                        <span className="admin-inbox__dot" role="img" aria-label="Unread" />
                      ) : null}
                      <span className="hq-cut">{item.title}</span>
                    </span>
                    <span className="admin-inbox__row-why hq-cut">
                      {item.label} · {item.why}
                    </span>
                  </span>
                  <span className="admin-inbox__when" title={formatDay(item.since)}>
                    {item.kind === 'billing' ? '' : waitedShort(item.since)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-inbox__detail" aria-label={selected?.title ?? 'Item'} hidden={narrow && !showDetail}>
        {showDetail ? (
          <div className="admin-inbox__bar">
            {narrow ? (
              <button type="button" className="admin-inbox__back" onClick={() => open(null)}>
                <HqIcon name="left" />
                Inbox
              </button>
            ) : (
              <span className="hq-chip">{selected?.label ?? 'Handled'}</span>
            )}
            {selected ? (
              <span className="admin-inbox__place">
                {at + 1} of {shown.length}
              </span>
            ) : null}
            <span className="admin-inbox__step">
              <button
                type="button"
                className="hq-icon-btn"
                aria-label="Previous"
                disabled={at <= 0}
                onClick={() => open(shown[at - 1].key)}
              >
                <HqIcon name="up" />
              </button>
              <button
                type="button"
                className="hq-icon-btn"
                aria-label="Next"
                disabled={at < 0 || at >= shown.length - 1}
                onClick={() => open(shown[at + 1].key)}
              >
                <HqIcon name="down" />
              </button>
            </span>
          </div>
        ) : null}
        <div className="admin-inbox__scroll" ref={scroller}>
          {selected ? (
            <InboxDetail key={selected.key} item={selected} submissions={inbox.submissions} />
          ) : closedTicket ? (
            <TicketDetail ticketId={closedTicket} />
          ) : inbox.loading ? (
            <p className="admin-inbox__empty">Loading…</p>
          ) : missing ? (
            <div className="admin-inbox__clear">
              <HqIcon name="check" size={28} />
              <p>That one isn’t waiting any more.</p>
            </div>
          ) : !shown.length ? (
            <div className="admin-inbox__clear">
              <HqIcon name="check" size={28} />
              <p>All clear.</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/** What an item says, then its facts, then its actions in a footer that stays in reach. */
function Detail({ title, sub, facts, children, actions }: {
  title: string;
  sub?: string;
  facts?: Array<[string, ReactNode]>;
  children?: ReactNode;
  actions: ReactNode;
}) {
  const rows = (facts ?? []).filter(([, value]) => value);
  return (
    <div className="admin-inbox__card">
      <div className="admin-inbox__title-block">
        <h2 className="admin-inbox__title">{title}</h2>
        {sub ? <p className="admin-inbox__sub">{sub}</p> : null}
      </div>
      {children}
      {rows.length ? (
        <dl className="hq-facts">
          {rows.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <footer className="hq-foot">{actions}</footer>
    </div>
  );
}

function InboxDetail({
  item,
  submissions,
}: {
  item: InboxItem;
  submissions: ReturnType<typeof useAdminInbox>['submissions'];
}) {
  const { actions, dialogs } = useRequestDecisions();

  switch (item.kind) {
    case 'request': {
      const row = item.application;
      return (
        <>
          <Detail
            title={row.name}
            sub={[churchLocation(row), `asked ${daysAgo(row.createdAt)}`].filter(Boolean).join(' · ')}
            facts={[
              ['Who asked', [row.applicantName, row.applicantRole].filter(Boolean).join(', ')],
              ['Email', row.contactEmail ? <a href={`mailto:${row.contactEmail}`}>{row.contactEmail}</a> : null],
              ['Account', row.applicantUserId ? 'Has one' : 'Not yet. They need one before you can approve.'],
              ['Directory', row.hmcChurchId ? 'In Here’s My Church' : 'Not in Here’s My Church'],
              ['Starting with', row.startWith],
              ['When', row.startWhen],
              ['On a Sunday', row.sundaySize],
              ['Already picked it', row.interestCount ? `${row.interestCount} ${row.interestCount === 1 ? 'person' : 'people'}` : null],
            ]}
            actions={actions(row)}
          >
            {row.notes ? <blockquote className="admin-inbox__quote">{row.notes}</blockquote> : null}
          </Detail>
          {dialogs}
        </>
      );
    }

    case 'church': {
      const { church, reasons } = item;
      const h = church.health;
      return (
        <Detail
          title={church.name}
          sub={churchLocation(church)}
          facts={[
            ['Why', reasons.map((r) => ATTENTION_LABEL[r]).join(', ')],
            ['Plan', planLabel(church)],
            ['Pilot ends', church.pilotUntil ? formatDay(church.pilotUntil) : null],
            ['Last post', h ? (h.lastPostAt ? daysAgo(h.lastPostAt) : 'Never') : null],
            ['People', h ? `${h.connectedCount} connected, ${h.staffCount} staff` : null],
          ]}
          actions={
            <Link to={`${prototypeAdminChurchesRouteTo()}/${church.id}` as never} className="admin-action-btn admin-action-btn--primary">
              Open church
            </Link>
          }
        >
          <p className="admin-inbox__text">A note on the church’s page clears a check-in for two weeks.</p>
        </Detail>
      );
    }

    case 'billing':
      return (
        <Detail
          title={item.title}
          actions={
            <a className="admin-action-btn admin-action-btn--primary" href="https://polar.sh/dashboard" target="_blank" rel="noreferrer">
              Open Polar
            </a>
          }
        >
          <p className="admin-inbox__text">
            Polar has no church products yet, so{' '}
            {item.pilotCount === 1 ? 'the church in a pilot' : `the ${item.pilotCount} churches in a pilot`} can’t pay when
            the pilot ends. Until then, record invoices on the church’s page.
          </p>
        </Detail>
      );

    case 'support':
      return <TicketDetail ticketId={item.ticket.id} />;

    case 'discover': {
      const row = submissions.find((s) => s.id === item.submissionId);
      return row ? <SubmissionCard row={row} /> : <p className="admin-churches__muted">Loading…</p>;
    }

    case 'family':
      return (
        <Detail
          title={item.family.name}
          sub={item.why}
          actions={
            <Link to={`${prototypeAdminFamiliesRouteTo()}/${item.family.id}` as never} className="admin-action-btn admin-action-btn--primary">
              Open family
            </Link>
          }
        >
          <p className="admin-inbox__text">
            Somebody in this family asked Harvous to look at a role request. The family’s page has the request and its history.
          </p>
        </Detail>
      );

    default:
      return <ProblemDetail item={item} />;
  }
}

function ProblemDetail({ item }: { item: Extract<InboxItem, { kind: 'problem' }> }) {
  const { issue } = item;
  const events = useAdminDiagnosticIssueEvents(issue.issueSignature);
  const triage = useUpdateDiagnosticTriage();
  const last = events.data?.events[0];
  const mark = (status: 'resolved' | 'ignored', done: string) =>
    triage.mutate(
      { signature: issue.issueSignature, status },
      {
        onSuccess: () => window.toast?.success(done),
        onError: (err) => window.toast?.error(err.message),
      },
    );

  return (
    <Detail
      title={item.title}
      sub={`Seen ${issue.count === 1 ? 'once' : `${issue.count} times`}, last ${daysAgo(issue.lastSeen)}`}
      facts={[
        ['Where', issue.topRoute],
        ['App version', last?.appVersion],
        ['Device', last?.platform],
        ['From', issue.sources.join(', ')],
        ['Note', issue.adminNotes],
      ]}
      actions={
        <>
          <button
            type="button"
            className="admin-action-btn admin-action-btn--primary"
            disabled={triage.isPending}
            onClick={() => mark('resolved', 'Marked fixed')}
          >
            Mark fixed
          </button>
          <button type="button" className="admin-action-btn" disabled={triage.isPending} onClick={() => mark('ignored', 'Ignored')}>
            Ignore
          </button>
        </>
      }
    >
      {last?.stack ? <pre className="admin-inbox__stack">{last.stack}</pre> : null}
    </Detail>
  );
}
