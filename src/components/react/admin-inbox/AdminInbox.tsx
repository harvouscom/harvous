/**
 * The admin's home (Derek, 2026-12-17, canvas "How the church admin should work", page "The whole
 * admin": B, one inbox and a Go to bar). Everything waiting on a person, from every section, in
 * one list, oldest first; the one you pick opens beside it with what it needs to be done there.
 * Done items leave the list. Numbers stay under Usage, Pulse and Reports.
 */
import { useEffect, useState, type MouseEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '../Icon';
import { TicketDetail } from '../AdminSupportPanel';
import { SubmissionCard } from '../../../../spa/src/pages/AdminDiscoverPage';
import { useAdminInbox } from '@/hooks/queries/useAdminInbox';
import { useUpdateSupportTicket } from '@/hooks/queries/useAdminSupport';
import {
  prototypeAdminChurchesRouteTo,
  prototypeAdminDiscoverRouteTo,
  prototypeAdminFamiliesRouteTo,
  prototypeAdminSupportRouteTo,
} from '@/lib/prototype-path';
import { useRequestDecisions } from '../admin-churches/request-decisions';
import { ATTENTION_LABEL, churchLocation, formatDay, healthLine } from '../admin-churches/church-admin-view';
import { openAdminGoTo } from './admin-sections';
import { INBOX_FILTERS, waitedShort, type InboxFilter, type InboxItem } from './inbox-model';
import '@/styles/admin-usage.css';
import '@/styles/admin-publish.css';
import '@/styles/admin-churches.css';
import '@/styles/admin-inbox.css';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const NARROW = '(max-width: 899px)';

export default function AdminInbox() {
  const inbox = useAdminInbox();
  const updateTicket = useUpdateSupportTicket();
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(NARROW).matches);

  useEffect(() => {
    const mq = window.matchMedia?.(NARROW);
    if (!mq) return;
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const shown = filter === 'all' ? inbox.items : inbox.items.filter((item) => item.filter === filter);
  /* On a wide screen something is always open: the pick, or the oldest once the pick is done.
     On a phone the list comes first and an item opens in its place. */
  const selected = shown.find((item) => item.key === selectedKey) ?? (narrow ? null : (shown[0] ?? null));

  const select = (item: InboxItem) => {
    setSelectedKey(item.key);
    if (item.kind === 'support' && item.ticket.unread) {
      updateTicket.mutate({ id: item.ticket.id, read: true });
    }
  };

  const goToHint = `${isMac ? '⌘' : 'Ctrl+'}K`;

  return (
    <div className="admin-inbox" data-open={narrow && selected ? 'true' : 'false'}>
      <button type="button" className="admin-inbox__goto" onClick={openAdminGoTo}>
        <Icon name="magnifying-glass" size={15} aria-hidden />
        <span className="admin-inbox__goto-label">Go to</span>
        <span className="admin-inbox__goto-hint">A church, a person, a ticket, a page…</span>
        <kbd className="admin-goto__kbd">{goToHint}</kbd>
      </button>

      <div className="admin-inbox__filters" role="tablist" aria-label="Show">
        {INBOX_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            className="admin-inbox__filter"
            data-active={filter === f.key ? 'true' : 'false'}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="admin-inbox__filter-count">{inbox.counts[f.key]}</span>
          </button>
        ))}
      </div>

      {inbox.failed.length ? (
        <p className="admin-publish__message admin-publish__message--error">
          {inbox.failed.join(', ')} didn’t load, so the inbox may be missing items. Try again in a moment.
        </p>
      ) : null}

      <div className="admin-inbox__layout">
        <section className="admin-inbox__list-wrap" aria-label="Waiting on you">
          {inbox.loading && inbox.items.length === 0 ? (
            <p className="admin-inbox__empty">Loading…</p>
          ) : shown.length === 0 ? (
            <p className="admin-inbox__empty">
              {filter === 'all' ? 'Nothing is waiting on you.' : 'Nothing waiting here.'}
            </p>
          ) : (
            <ul className="admin-inbox__list">
              {shown.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="admin-inbox__row"
                    data-active={selected?.key === item.key ? 'true' : 'false'}
                    aria-current={selected?.key === item.key ? 'true' : undefined}
                    onClick={() => select(item)}
                  >
                    <span className="admin-churches__kind">{item.label}</span>
                    <span className="admin-inbox__row-main">
                      <span className="admin-inbox__row-title">
                        {item.kind === 'support' && item.ticket.unread ? (
                          <span className="admin-inbox__dot" aria-label="Unread" />
                        ) : null}
                        {item.title}
                      </span>
                      <span className="admin-churches__meta">{item.why}</span>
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

        {selected ? (
          <aside className="admin-inbox__detail" aria-label={selected.title}>
            {narrow ? (
              <button type="button" className="admin-inbox__back" onClick={() => setSelectedKey(null)}>
                <Icon name="caret-left" size={12} aria-hidden /> Inbox
              </button>
            ) : null}
            <InboxDetail key={selected.key} item={selected} submissions={inbox.submissions} />
          </aside>
        ) : null}
      </div>

      <p className="admin-inbox__foot">Done items leave the inbox. Numbers live under Usage, Pulse and Reports.</p>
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
  const navigate = useNavigate();
  const { actions, dialogs } = useRequestDecisions();

  const link = (to: string) => ({
    href: to,
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate({ to: to as never });
    },
  });

  if (item.kind === 'request') {
    const row = item.application;
    const facts = [
      row.contactEmail,
      row.startWith ? `Starting with ${row.startWith}` : null,
      row.startWhen,
      row.sundaySize ? `${row.sundaySize} on a Sunday` : null,
    ].filter(Boolean);
    return (
      <div className="admin-inbox__card">
        <h2 className="admin-inbox__title">{row.name}</h2>
        <p className="admin-churches__meta">
          {[churchLocation(row), `asked ${formatDay(row.createdAt)}`].filter(Boolean).join(' · ')}
        </p>
        <p className="admin-inbox__text">{item.why}</p>
        {facts.length ? <p className="admin-churches__meta">{facts.join(' · ')}</p> : null}
        {row.notes ? <p className="admin-churches__note">{row.notes}</p> : null}
        {actions(row)}
        <a className="admin-inbox__more" {...link(prototypeAdminChurchesRouteTo())}>
          All requests in Churches
        </a>
        {dialogs}
      </div>
    );
  }

  if (item.kind === 'church') {
    const to = `${prototypeAdminChurchesRouteTo()}/${item.church.id}`;
    return (
      <div className="admin-inbox__card">
        <h2 className="admin-inbox__title">{item.church.name}</h2>
        <p className="admin-churches__meta">{healthLine(item.church)}</p>
        <p className="admin-inbox__text">
          {[item.reasons.map((r) => ATTENTION_LABEL[r]).join(', '), item.church.pilotUntil ? `pilot ends ${formatDay(item.church.pilotUntil)}` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="admin-churches__meta">A note on the church’s page clears a check-in for two weeks.</p>
        <div className="admin-churches__actions">
          <a className="admin-action-btn admin-action-btn--primary" {...link(to)}>
            Open church
          </a>
        </div>
      </div>
    );
  }

  if (item.kind === 'billing') {
    return (
      <div className="admin-inbox__card">
        <h2 className="admin-inbox__title">Church plan checkout</h2>
        <p className="admin-inbox__text">
          Polar has no church products yet, so{' '}
          {item.pilotCount === 1 ? 'the church in a pilot' : `the ${item.pilotCount} churches in a pilot`} can’t pay
          when the pilot ends. Until then, record invoices on the church’s page.
        </p>
        <div className="admin-churches__actions">
          <a
            className="admin-action-btn admin-action-btn--primary"
            href="https://polar.sh/dashboard"
            target="_blank"
            rel="noreferrer"
          >
            Set up in Polar
          </a>
        </div>
      </div>
    );
  }

  if (item.kind === 'support') {
    return (
      <div className="admin-inbox__embed">
        <TicketDetail ticketId={item.ticket.id} />
        <a className="admin-inbox__more" {...link(prototypeAdminSupportRouteTo())}>
          All tickets in Support
        </a>
      </div>
    );
  }

  if (item.kind === 'discover') {
    const row = submissions.find((s) => s.id === item.submissionId);
    return (
      <div className="admin-inbox__embed">
        {row ? <SubmissionCard row={row} /> : <p className="admin-churches__muted">Loading…</p>}
        <a className="admin-inbox__more" {...link(prototypeAdminDiscoverRouteTo())}>
          All submissions in Discover
        </a>
      </div>
    );
  }

  const to = `${prototypeAdminFamiliesRouteTo()}/${item.family.id}`;
  return (
    <div className="admin-inbox__card">
      <h2 className="admin-inbox__title">{item.family.name}</h2>
      <p className="admin-inbox__text">{item.why}</p>
      <p className="admin-churches__meta">
        A role request in this family was escalated to Harvous. The family’s page has the request, its history and
        the overrides.
      </p>
      <div className="admin-churches__actions">
        <a className="admin-action-btn admin-action-btn--primary" {...link(to)}>
          Open family
        </a>
      </div>
    </div>
  );
}
