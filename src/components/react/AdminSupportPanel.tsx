import React, { useEffect, useState } from 'react';
import {
  useAddSupportTicketNote,
  useAdminSupportTicket,
  useAdminSupportTickets,
  useUpdateSupportTicket,
  type SupportTicketListFilter,
  type SupportTicketListItem,
} from '@/hooks/queries/useAdminSupport';
import { buildTicketReplyMailto } from '@/utils/support-mailto';
import { formatSupportTicketRef } from '@/utils/support-tickets';
import '@/styles/admin-usage.css';
import '@/styles/admin-support.css';

function SupportChip({
  children,
  muted = false,
}: {
  children: React.ReactNode;
  muted?: boolean;
}) {
  return <span className={`hq-chip${muted ? ' hq-chip--muted' : ''}`}>{children}</span>;
}

function SupportFilterChipBar({
  filter,
  onFilter,
}: {
  filter: SupportTicketListFilter;
  onFilter: (next: SupportTicketListFilter) => void;
}) {
  const filters: { key: SupportTicketListFilter; label: string }[] = [
    { key: 'open', label: 'Open' },
    { key: 'all', label: 'All' },
    { key: 'closed', label: 'Closed' },
  ];

  return (
    <div className="hq-seg" role="group" aria-label="Ticket filter">
      {filters.map((f) => (
        <button
          key={f.key}
          type="button"
          aria-pressed={filter === f.key}
          data-active={filter === f.key}
          className="hq-seg__item"
          onClick={() => onFilter(f.key)}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

function formatWhen(iso: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

/** `shared_spaces` -> `Shared spaces`. The keys are stable ids, not display text. */
function formatFeatureLabel(key: string): string {
  const spaced = key.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatMemberSince(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return iso;
  }
}

function relativeWhen(iso: string): string {
  if (!iso) return '—';
  try {
    const date = new Date(iso);
    const diffMs = Date.now() - date.getTime();
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
  } catch {
    return iso;
  }
}

function messagePreview(message: string): string {
  const line = message.trim().split('\n')[0] ?? '';
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}

function TicketListRow({
  ticket,
  selected,
  onSelect,
}: {
  ticket: SupportTicketListItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const ticketRef = formatSupportTicketRef(ticket.ticketNumber, ticket.id);

  return (
    <button
      type="button"
      className={`admin-support__row${ticket.unread ? ' admin-support__row--unread' : ''}`}
      data-active={selected ? 'true' : 'false'}
      onClick={onSelect}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="admin-support__row-top">
        {ticket.unread ? <span className="admin-support__unread-dot" aria-hidden /> : null}
        <span className="admin-support__ticket-ref">#{ticketRef}</span>
        {ticket.topic ? <SupportChip>{ticket.topic}</SupportChip> : null}
        <SupportChip muted={ticket.status === 'closed'}>
          {ticket.status === 'open' ? 'Open' : 'Closed'}
        </SupportChip>
        <span className="admin-support__when">{relativeWhen(ticket.createdAt)}</span>
      </div>
      <p className="admin-support__preview">{messagePreview(ticket.message)}</p>
      <p className="admin-support__user">
        {ticket.userName || 'Unknown user'}
        {ticket.userEmail ? ` · ${ticket.userEmail}` : ''}
      </p>
    </button>
  );
}

export function TicketDetail({ ticketId, onClose }: { ticketId: string; onClose?: () => void }) {
  const detail = useAdminSupportTicket(ticketId);
  const update = useUpdateSupportTicket();
  const addNote = useAddSupportTicketNote();
  const [noteDraft, setNoteDraft] = useState('');

  const ticket = detail.data?.ticket;

  if (detail.isLoading) {
    return <p className="admin-support__muted">Loading ticket…</p>;
  }

  if (detail.isError) {
    return <p className="admin-support__error">{detail.error.message}</p>;
  }

  if (!ticket) {
    return <p className="admin-support__muted">Ticket not found.</p>;
  }

  const setStatus = (status: 'open' | 'closed') => {
    update.mutate({ id: ticket.id, status });
  };

  const addTriageNote = () => {
    const note = noteDraft.trim();
    if (!note) return;
    addNote.mutate(
      { id: ticket.id, note },
      {
        onSuccess: () => setNoteDraft(''),
        onError: (err) => window.toast?.error(err.message),
      },
    );
  };

  const ticketRef = formatSupportTicketRef(ticket.ticketNumber, ticket.id);

  const replyHref =
    ticket.userEmail &&
    buildTicketReplyMailto({
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket.id,
      userEmail: ticket.userEmail,
      topic: ticket.topic as 'Bug' | 'Idea' | 'Question' | null,
      originalMessage: ticket.message,
      userName: ticket.userName,
    });

  return (
    <article className="admin-support__detail">
      {onClose ? (
        <button type="button" className="admin-support__back" onClick={onClose}>
          Back to list
        </button>
      ) : null}

      <header className="admin-support__detail-header">
        <h2 className="admin-support__detail-user">{ticket.userName || ticket.userEmail || 'Unknown user'}</h2>
        <p className="admin-support__detail-email">
          {[ticket.topic, `#${ticketRef}`, formatWhen(ticket.createdAt)].filter(Boolean).join(' · ')}
        </p>
        {ticket.status === 'closed' || ticket.repliedAt ? (
          <div className="admin-support__detail-meta">
            {ticket.status === 'closed' ? <SupportChip muted>Closed</SupportChip> : null}
            {ticket.repliedAt ? (
              <SupportChip muted>
                Replied {relativeWhen(ticket.repliedAt)}
                <button
                  type="button"
                  className="admin-support__undo-replied"
                  onClick={() => update.mutate({ id: ticket.id, replied: false })}
                  disabled={update.isPending}
                >
                  Undo
                </button>
              </SupportChip>
            ) : null}
          </div>
        ) : null}
      </header>

      <p className="admin-support__message">{ticket.message}</p>

      <dl className="hq-facts">
        {ticket.userEmail ? (
          <div>
            <dt>Email</dt>
            <dd>{ticket.userEmail}</dd>
          </div>
        ) : null}
        <div>
          <dt>Access</dt>
          {/* Shown even when empty: "this person has no paid access" is the answer a support
              agent needs, and a missing row reads as "we didn't check". */}
          <dd>{ticket.userFeatures.length > 0 ? ticket.userFeatures.map(formatFeatureLabel).join(', ') : 'Free'}</dd>
        </div>
        {ticket.userAccountCreatedAt ? (
          <div>
            <dt>Member since</dt>
            <dd>{formatMemberSince(ticket.userAccountCreatedAt)}</dd>
          </div>
        ) : null}
        {ticket.clientEnvironment ? (
          <div>
            <dt>Device</dt>
            <dd>{ticket.clientEnvironment}</dd>
          </div>
        ) : null}
        {ticket.appVersion ? (
          <div>
            <dt>App version</dt>
            <dd>{ticket.appVersion}</dd>
          </div>
        ) : null}
      </dl>

      <div className="admin-support__note">
        <h3 className="admin-support__note-label">Notes</h3>
        {ticket.notes.length > 0 ? (
          <ul className="admin-support__note-list">
            {ticket.notes.map((entry) => (
              <li key={entry.id} className="admin-support__note-entry">
                <p className="admin-support__note-entry-when">{formatWhen(entry.createdAt)}</p>
                <p className="admin-support__note-entry-text">{entry.note}</p>
              </li>
            ))}
          </ul>
        ) : null}
        <textarea
          id={`admin-note-${ticket.id}`}
          className="admin-support__note-input"
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          rows={2}
          placeholder="A note only admins see"
          aria-label="New note"
        />
        <button
          type="button"
          className="admin-action-btn"
          onClick={addTriageNote}
          disabled={!noteDraft.trim() || addNote.isPending}
        >
          {addNote.isPending ? 'Adding…' : 'Add note'}
        </button>
      </div>

      <footer className="hq-foot">
        {replyHref ? (
          <a
            className="admin-action-btn admin-action-btn--primary"
            href={replyHref}
            onClick={() => update.mutate({ id: ticket.id, replied: true })}
          >
            Reply by email
          </a>
        ) : (
          <span className="admin-support__muted">No email on file for reply.</span>
        )}
        {ticket.status === 'open' ? (
          <button
            type="button"
            className="admin-action-btn"
            onClick={() => setStatus('closed')}
            disabled={update.isPending}
          >
            Mark closed
          </button>
        ) : (
          <button
            type="button"
            className="admin-action-btn"
            onClick={() => setStatus('open')}
            disabled={update.isPending}
          >
            Reopen
          </button>
        )}
        {!ticket.unread ? (
          <button
            type="button"
            className="admin-action-btn"
            onClick={() => update.mutate({ id: ticket.id, read: false })}
            disabled={update.isPending}
          >
            Mark unread
          </button>
        ) : null}
      </footer>
    </article>
  );
}

export default function AdminSupportPanel() {
  const [filter, setFilter] = useState<SupportTicketListFilter>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = useAdminSupportTickets(filter);
  const updateTicket = useUpdateSupportTicket();

  const tickets = list.data?.tickets ?? [];

  useEffect(() => {
    if (selectedId && !tickets.some((t) => t.id === selectedId)) {
      setSelectedId(null);
    }
  }, [tickets, selectedId]);

  if (list.isLoading) {
    return <p className="admin-support__muted">Loading…</p>;
  }

  if (list.isError) {
    return <p className="admin-support__error">{list.error.message}</p>;
  }

  return (
    <div className="admin-support">
      <SupportFilterChipBar
        filter={filter}
        onFilter={(next) => {
          setFilter(next);
          setSelectedId(null);
        }}
      />

      <div className={`admin-support__layout${selectedId ? ' admin-support__layout--detail' : ''}`}>
        <div className="admin-support__list" aria-label="Support tickets">
          {tickets.length === 0 ? (
            <p className="admin-support__muted admin-support__none">
              {filter === 'open' ? 'No open tickets.' : 'No tickets here.'}
            </p>
          ) : (
            tickets.map((ticket) => (
              <TicketListRow
                key={ticket.id}
                ticket={ticket}
                selected={selectedId === ticket.id}
                onSelect={() => {
                  if (ticket.unread) {
                    updateTicket.mutate({ id: ticket.id, read: true });
                  }
                  setSelectedId(ticket.id);
                }}
              />
            ))
          )}
        </div>

        {selectedId ? (
          <div className="admin-support__detail-pane">
            <TicketDetail ticketId={selectedId} onClose={() => setSelectedId(null)} />
          </div>
        ) : (
          <div className="admin-support__detail-pane admin-support__detail-pane--empty">
            <p className="admin-support__muted">Pick a ticket to read it.</p>
          </div>
        )}
      </div>
    </div>
  );
}
