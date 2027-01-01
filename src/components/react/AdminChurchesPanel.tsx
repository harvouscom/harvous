/**
 * /admin/churches (Derek, 2027-01-01, canvas "What if the admin were its own app?": A). Every
 * church in one table, whatever stage it is in, with the stages as counts on top that narrow it.
 * What needs doing waits in the inbox, and a request opens there; a church opens its own page.
 */
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import {
  useAdminChurches,
  useAdminHmcInterest,
  useAdminChurchApplications,
  type AdminChurch,
  type AdminHmcInterestRow,
} from '@/hooks/queries/useAdminChurches';
import { prototypeAdminRouteTo } from '@/lib/prototype-path';
import type { HmcChurchPick } from './HmcChurchPicker';
import AdminDialog from './AdminDialog';
import HqIcon from './hq/HqIcon';
import { RegisterChurchForm } from './admin-churches/forms';
import {
  ATTENTION_LABEL,
  applicationMatches,
  churchLocation,
  churchMatches,
  churchStage,
  daysAgo,
  formatDay,
  leadMatches,
  pilotDaysLeft,
  type ChurchStage,
} from './admin-churches/church-admin-view';
import '@/styles/admin-usage.css';
import '@/styles/admin-publish.css';
import '@/styles/admin-churches.css';

type Stage = ChurchStage | 'requests' | 'leads';

/** In the order the table lists them: who is using it, who is asking, who might. */
const STAGES: Array<{ key: Stage; label: string; one: string }> = [
  { key: 'pilot', label: 'In a pilot', one: 'In a pilot' },
  { key: 'paid', label: 'Paid', one: 'Paid' },
  { key: 'requests', label: 'Requests', one: 'Request' },
  { key: 'leads', label: 'Leads', one: 'Lead' },
  { key: 'ended', label: 'Ended', one: 'Ended' },
];

type Row = {
  key: string;
  stage: Stage;
  name: string;
  place: string;
  people: string;
  next: string;
  matches: (q: string) => boolean;
  /** What a click on the name does, and the row's one button. */
  nameCell: (children: ReactNode) => ReactNode;
  action: ReactNode;
};

export type AdminChurchesPanelProps = {
  /** The church page's address, for a real link (open in a new tab works). */
  churchHref: (churchId: string) => string;
  /** In-app navigation to a church's page. */
  onOpenChurch: (churchId: string) => void;
};

export default function AdminChurchesPanel({ churchHref, onOpenChurch }: AdminChurchesPanelProps) {
  const churches = useAdminChurches();
  const applications = useAdminChurchApplications();
  const interest = useAdminHmcInterest();

  const [query, setQuery] = useState('');
  const [stage, setStage] = useState<Stage | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addPick, setAddPick] = useState<HmcChurchPick | null>(null);
  const [decidedOpen, setDecidedOpen] = useState(false);

  const churchList = useMemo(() => churches.data?.churches ?? [], [churches.data]);
  const pending = useMemo(() => applications.data?.applications ?? [], [applications.data]);
  const leads = useMemo(
    () =>
      (interest.data?.interest ?? [])
        .filter((row) => !row.registeredChurchId)
        .sort((a, b) => b.userCount - a.userCount),
    [interest.data],
  );

  const openChurch = (churchId: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onOpenChurch(churchId);
  };

  const registerLead = (row: AdminHmcInterestRow) => {
    setAddPick({
      id: row.hmcChurchId,
      shortId: '',
      name: row.churchName || row.hmcChurchId,
      city: row.churchCity ?? '',
      state: row.churchState ?? '',
    });
    setAddOpen(true);
  };

  const now = Date.now();
  const nextFor = (church: AdminChurch): string => {
    const reasons = (church.attention ?? []).map((r) => ATTENTION_LABEL[r]);
    if (reasons.length) return reasons.join(', ');
    const left = pilotDaysLeft(church, now);
    if (left !== null) return `${left} ${left === 1 ? 'day' : 'days'} left`;
    return church.health?.lastPostAt ? `Last post ${daysAgo(church.health.lastPostAt, now)}` : '';
  };

  const rows: Row[] = [
    ...churchList.map((church): Row => {
      const link = (className: string, children: ReactNode) => (
        <a className={className} href={churchHref(church.id)} onClick={openChurch(church.id)}>
          {children}
        </a>
      );
      return {
        key: church.id,
        stage: churchStage(church, now),
        name: church.name,
        place: churchLocation(church),
        people: church.health ? `${church.health.connectedCount} connected, ${church.health.staffCount} staff` : '',
        next: nextFor(church),
        matches: (q) => churchMatches(q, church),
        nameCell: (children) => link('admin-churches__name', children),
        action: link('admin-action-btn', 'Open'),
      };
    }),
    ...pending.map((row): Row => {
      const link = (className: string, children: ReactNode) => (
        <Link className={className} to={prototypeAdminRouteTo()} search={{ item: `r:${row.id}` } as never}>
          {children}
        </Link>
      );
      return {
        key: row.id,
        stage: 'requests',
        name: row.name,
        place: churchLocation(row),
        people: row.applicantUserId ? 'Has an account' : 'No account yet',
        next: `Asked ${daysAgo(row.createdAt, now)}`,
        matches: (q) => applicationMatches(q, row),
        nameCell: (children) => link('admin-churches__name', children),
        action: link('admin-action-btn', 'Review'),
      };
    }),
    ...leads.map(
      (row): Row => ({
        key: row.hmcChurchId,
        stage: 'leads',
        name: row.churchName || row.hmcChurchId,
        place: [row.churchCity, row.churchState].filter(Boolean).join(', '),
        people: `${row.userCount} picked it`,
        next: 'Not on Harvous',
        matches: (q) => leadMatches(q, row),
        nameCell: (children) => <span className="admin-churches__name">{children}</span>,
        action: (
          <button type="button" className="admin-action-btn" onClick={() => registerLead(row)}>
            Register
          </button>
        ),
      }),
    ),
  ];
  const order = (row: Row) => STAGES.findIndex((s) => s.key === row.stage);
  rows.sort((a, b) => order(a) - order(b));

  const q = query.trim();
  const shown = rows.filter((row) => (!stage || row.stage === stage) && (!q || row.matches(q)));
  const loading = churches.isLoading || applications.isLoading || interest.isLoading;
  const failed = churches.isError || applications.isError || interest.isError;

  return (
    <div className="admin-churches">
      <div className="hq-page__tools">
        <label className="hq-find">
          <HqIcon name="search" size={16} />
          <input
            type="search"
            placeholder="A church, a town, a person"
            aria-label="Find a church"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="admin-action-btn admin-action-btn--primary"
          onClick={() => {
            setAddPick(null);
            setAddOpen(true);
          }}
        >
          <HqIcon name="plus" size={16} />
          Add church
        </button>
      </div>

      <div className="admin-churches__stages" role="group" aria-label="Where they are">
        {STAGES.map((s) => (
          <button
            key={s.key}
            type="button"
            className="admin-churches__stage"
            aria-pressed={stage === s.key}
            data-active={stage === s.key}
            onClick={() => setStage((was) => (was === s.key ? null : s.key))}
          >
            <span className="admin-churches__stage-count">{rows.filter((row) => row.stage === s.key).length}</span>
            <span className="admin-churches__stage-label">
              <span className="hq-dot" data-stage={s.key} aria-hidden="true" />
              {s.label}
            </span>
          </button>
        ))}
      </div>

      {failed ? (
        <p className="admin-publish__message admin-publish__message--error" role="alert">
          Some of this didn’t load. Try again in a moment.
        </p>
      ) : null}

      {shown.length ? (
        <table className="hq-table admin-churches__every">
          <thead>
            <tr>
              <th scope="col">Church</th>
              <th scope="col">Where it is</th>
              <th scope="col">People</th>
              <th scope="col">Next</th>
              <th scope="col">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  {row.nameCell(
                    <>
                      <span className="hq-tile" aria-hidden="true">
                        {row.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="admin-churches__name-text">
                        <strong>{row.name}</strong>
                        {row.place ? <span>{row.place}</span> : null}
                      </span>
                    </>,
                  )}
                </th>
                <td>
                  <span className="hq-chip">
                    <span className="hq-dot" data-stage={row.stage} aria-hidden="true" />
                    {STAGES[order(row)].one}
                  </span>
                </td>
                <td>{row.people}</td>
                <td>{row.next}</td>
                <td>{row.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="admin-publish__empty">
          {loading ? 'Loading…' : q ? `Nothing matches “${q}”.` : stage ? 'None right now.' : 'No churches yet.'}
        </p>
      )}

      {!q && !stage ? (
        <details
          className="admin-churches__register"
          open={decidedOpen}
          onToggle={(e) => setDecidedOpen((e.target as HTMLDetailsElement).open)}
        >
          <summary>
            <span className="admin-publish__space-title">Decided requests</span>
          </summary>
          {decidedOpen ? <DecidedRequests /> : null}
        </details>
      ) : null}

      <AdminDialog
        open={addOpen}
        title={addPick ? `Register ${addPick.name}` : 'Add a church'}
        description="For a church that didn’t send a request. Create its Clerk organization first (staff only, 20 at most; congregants never join it), then link its Here’s My Church listing."
        onClose={() => setAddOpen(false)}
      >
        <RegisterChurchForm
          key={addPick?.id ?? 'blank'}
          initialPick={addPick}
          onRegistered={(churchId) => {
            setAddOpen(false);
            setAddPick(null);
            void churches.refetch();
            onOpenChurch(churchId);
          }}
        />
      </AdminDialog>
    </div>
  );
}

function DecidedRequests() {
  const approved = useAdminChurchApplications('approved');
  const declined = useAdminChurchApplications('declined');
  const rows = [
    ...(approved.data?.applications ?? []).map((r) => ({ ...r, word: 'Approved' })),
    ...(declined.data?.applications ?? []).map((r) => ({ ...r, word: 'Declined' })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (approved.isLoading || declined.isLoading) return <p className="admin-churches__muted">Loading…</p>;
  if (rows.length === 0) return <p className="admin-churches__muted">Nothing decided yet.</p>;
  return (
    <ul className="admin-churches__list admin-churches__list--ruled">
      {rows.map((row) => (
        <li key={row.id} className="admin-churches__todo">
          <span className="admin-churches__kind">{row.word}</span>
          <div className="admin-churches__todo-main">
            <span className="admin-churches__todo-title">{row.name}</span>
            <span className="admin-churches__meta">
              {[
                churchLocation(row),
                [row.applicantName, row.applicantRole].filter(Boolean).join(', '),
                `asked ${formatDay(row.createdAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
