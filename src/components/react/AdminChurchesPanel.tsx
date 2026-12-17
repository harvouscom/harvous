/**
 * /admin/churches, the front page (Derek, 2026-12-17, canvas "How the church admin should work":
 * A's to-do and stages, and each church opens its own page as in C).
 *
 * Top to bottom: what needs you, oldest first, with one action each; then every church by where
 * it is (leads, requests, pilots, paid, ended); then decided requests. Search reaches across all
 * of them. A church opens its own page (AdminChurchDetail), which the page component routes to.
 */
import { useMemo, useState, type MouseEvent } from 'react';
import {
  useAdminChurches,
  useAdminHmcInterest,
  useAdminChurchApplications,
  useDecideChurchApplication,
  type AdminChurch,
  type AdminChurchApplication,
  type AdminHmcInterestRow,
} from '@/hooks/queries/useAdminChurches';
import type { HmcChurchPick } from './HmcChurchPicker';
import AdminDialog from './AdminDialog';
import { RegisterChurchForm } from './admin-churches/forms';
import {
  ATTENTION_LABEL,
  DAY_MS,
  applicationMatches,
  churchLocation,
  churchMatches,
  churchStage,
  daysAgo,
  formatDay,
  healthLine,
  leadMatches,
  needsYouItems,
  pilotDaysLeft,
  planLabel,
  setupMailto,
  type ChurchStage,
  type NeedsYouItem,
} from './admin-churches/church-admin-view';
import '@/styles/admin-usage.css';
import '@/styles/admin-publish.css';
import '@/styles/admin-churches.css';

type Stage = 'leads' | 'requests' | ChurchStage;

const STAGES: Array<{ key: Stage; label: string }> = [
  { key: 'leads', label: 'Leads' },
  { key: 'requests', label: 'Requests' },
  { key: 'pilot', label: 'In a pilot' },
  { key: 'paid', label: 'Paid' },
  { key: 'ended', label: 'Ended' },
];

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
  const decide = useDecideChurchApplication();

  const [query, setQuery] = useState('');
  const [stage, setStage] = useState<Stage>('pilot');
  const [addOpen, setAddOpen] = useState(false);
  const [addPick, setAddPick] = useState<HmcChurchPick | null>(null);
  const [approving, setApproving] = useState<AdminChurchApplication | null>(null);
  const [declining, setDeclining] = useState<AdminChurchApplication | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const [decidedOpen, setDecidedOpen] = useState(false);

  const churchList = useMemo(() => churches.data?.churches ?? [], [churches.data]);
  const billingReady = churches.data?.billingReady ?? true;
  const pending = applications.data?.applications ?? [];
  const leads = useMemo(
    () =>
      (interest.data?.interest ?? [])
        .filter((row) => !row.registeredChurchId)
        .sort((a, b) => b.userCount - a.userCount),
    [interest.data],
  );

  const now = Date.now();
  const byStage = useMemo(() => {
    const at = Date.now();
    const out: Record<ChurchStage, AdminChurch[]> = { pilot: [], paid: [], ended: [] };
    for (const church of churchList) out[churchStage(church, at)].push(church);
    out.pilot.sort((a, b) => (pilotDaysLeft(a, at) ?? 0) - (pilotDaysLeft(b, at) ?? 0));
    return out;
  }, [churchList]);

  const counts: Record<Stage, number> = {
    leads: leads.length,
    requests: pending.length,
    pilot: byStage.pilot.length,
    paid: byStage.paid.length,
    ended: byStage.ended.length,
  };

  const todo = needsYouItems({ applications: pending, churches: churchList, billingReady, now });
  const searching = query.trim().length > 0;
  const loading = churches.isLoading || applications.isLoading;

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

  const confirmApprove = () => {
    const row = approving;
    if (!row) return;
    decide.mutate(
      { id: row.id, decision: 'approve' },
      {
        onSuccess: (result) => {
          setApproving(null);
          window.toast?.success(
            `${row.name} is on Harvous` +
              (result.seededServiceTimes ? ` · ${result.seededServiceTimes} service times from the directory` : '') +
              (result.alreadyPickedCount ? ` · ${result.alreadyPickedCount} already picked it` : ''),
          );
        },
        onError: (err) => window.toast?.error(err.message),
      },
    );
  };

  const confirmDecline = () => {
    const row = declining;
    if (!row) return;
    decide.mutate(
      { id: row.id, decision: 'decline', note: declineNote.trim() || null },
      {
        onSuccess: () => {
          setDeclining(null);
          setDeclineNote('');
          window.toast?.success(`Declined ${row.name}`);
        },
        onError: (err) => window.toast?.error(err.message),
      },
    );
  };

  const requestActions = (row: AdminChurchApplication) => (
    <div className="admin-churches__actions">
      <button type="button" className="admin-action-btn" disabled={decide.isPending} onClick={() => setDeclining(row)}>
        Decline
      </button>
      {row.applicantUserId ? (
        <button
          type="button"
          className="admin-action-btn admin-action-btn--primary"
          disabled={decide.isPending}
          onClick={() => setApproving(row)}
        >
          Approve
        </button>
      ) : row.contactEmail ? (
        /* Approval makes the applicant the church's admin, so it waits for an account. This
           request attaches itself when they sign in with this email. */
        <a className="admin-action-btn admin-action-btn--primary" href={setupMailto(row, window.location.origin)}>
          Email setup link
        </a>
      ) : null}
    </div>
  );

  const requestWhy = (row: AdminChurchApplication) => {
    const waited = Math.max(0, Math.floor((now - new Date(row.createdAt).getTime()) / DAY_MS));
    return [
      `Waiting ${waited} ${waited === 1 ? 'day' : 'days'}`,
      [row.applicantName, row.applicantRole].filter(Boolean).join(', ') || null,
      row.applicantUserId ? 'has an account' : 'no Harvous account yet',
      row.hmcChurchId ? 'in Here’s My Church' : 'not in the directory',
      row.interestCount ? `${row.interestCount} already picked it` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const requestMore = (row: AdminChurchApplication) => {
    const parts = [
      row.contactEmail,
      row.startWith ? `Starting with ${row.startWith}` : null,
      row.startWhen,
      row.sundaySize ? `${row.sundaySize} on a Sunday` : null,
    ].filter(Boolean);
    return (
      <>
        {parts.length ? <span className="admin-churches__meta">{parts.join(' · ')}</span> : null}
        {row.notes ? <span className="admin-churches__note">{row.notes}</span> : null}
      </>
    );
  };

  const requestTitle = (row: AdminChurchApplication) => (
    <span className="admin-churches__todo-title">
      {row.name}
      {churchLocation(row) ? <span className="admin-churches__muted"> · {churchLocation(row)}</span> : null}
    </span>
  );

  const renderTodo = (item: NeedsYouItem) => {
    if (item.kind === 'request') {
      const row = item.application;
      return (
        <li key={item.key} className="admin-churches__todo">
          <span className="admin-churches__kind">Request</span>
          <div className="admin-churches__todo-main">
            {requestTitle(row)}
            <span className="admin-churches__meta">{requestWhy(row)}</span>
            {requestMore(row)}
          </div>
          {requestActions(row)}
        </li>
      );
    }
    if (item.kind === 'church') {
      const { church, reasons } = item;
      const left = pilotDaysLeft(church, now);
      const why = [
        reasons.map((r) => ATTENTION_LABEL[r]).join(', '),
        church.health?.lastPostAt ? `last post ${daysAgo(church.health.lastPostAt, now)}` : null,
        church.health ? `${church.health.connectedCount} connected` : null,
        left !== null ? `pilot ends ${formatDay(church.pilotUntil, { year: undefined })}, ${left} days left` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      const planReason = reasons.includes('lapsed') || reasons.includes('pilot_ending');
      return (
        <li key={item.key} className="admin-churches__todo">
          <span className="admin-churches__kind">{planReason ? 'Plan' : 'Check in'}</span>
          <div className="admin-churches__todo-main">
            <span className="admin-churches__todo-title">{church.name}</span>
            <span className="admin-churches__meta">{why}</span>
          </div>
          <div className="admin-churches__actions">
            <a
              className="admin-action-btn admin-action-btn--primary"
              href={churchHref(church.id)}
              onClick={openChurch(church.id)}
            >
              Open church
            </a>
          </div>
        </li>
      );
    }
    return (
      <li key={item.key} className="admin-churches__todo">
        <span className="admin-churches__kind">Billing</span>
        <div className="admin-churches__todo-main">
          <span className="admin-churches__todo-title">Church plan checkout</span>
          <span className="admin-churches__meta">
            Polar has no church products yet, so{' '}
            {item.pilotCount === 1 ? 'the church in a pilot' : `the ${item.pilotCount} churches in a pilot`} can’t pay
            when the pilot ends. Until then, record invoices on the church’s page.
          </span>
        </div>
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
      </li>
    );
  };

  const churchRow = (church: AdminChurch) => (
    <li key={church.id}>
      <a className="admin-churches__row-link" href={churchHref(church.id)} onClick={openChurch(church.id)}>
        <span className="admin-churches__todo-main">
          <span className="admin-churches__todo-title">{church.name}</span>
          <span className="admin-churches__meta">{healthLine(church, now)}</span>
        </span>
        <span className="admin-churches__chips">
          <span className="admin-publish__badge">{planLabel(church, now)}</span>
          {(church.attention ?? []).map((reason) => (
            <span key={reason} className="admin-publish__badge">
              {ATTENTION_LABEL[reason]}
            </span>
          ))}
        </span>
        <span className="admin-churches__chevron" aria-hidden>
          ›
        </span>
      </a>
    </li>
  );

  const requestRow = (row: AdminChurchApplication) => (
    <li key={row.id} className="admin-churches__todo">
      <div className="admin-churches__todo-main">
        {requestTitle(row)}
        <span className="admin-churches__meta">{requestWhy(row)}</span>
        {requestMore(row)}
      </div>
      {requestActions(row)}
    </li>
  );

  const leadRow = (row: AdminHmcInterestRow) => {
    const place = [row.churchCity, row.churchState].filter(Boolean).join(', ');
    return (
      <li key={row.hmcChurchId} className="admin-churches__todo">
        <div className="admin-churches__todo-main">
          <span className="admin-churches__todo-title">{row.churchName || row.hmcChurchId}</span>
          <span className="admin-churches__meta">
            {row.userCount === 1 ? '1 person picked it' : `${row.userCount} people picked it`}
            {place ? ` · ${place}` : ''}
          </span>
        </div>
        <div className="admin-churches__actions">
          <button type="button" className="admin-action-btn" onClick={() => registerLead(row)}>
            Register
          </button>
        </div>
      </li>
    );
  };

  const stageList = () => {
    if (stage === 'leads') {
      return leads.length ? (
        <>
          <p className="admin-churches__intro">
            Churches people picked in Settings › My Church that aren’t on Harvous yet, most picked first. Everyone who
            picked one is connected the moment it’s registered.
          </p>
          <ul className="admin-churches__list">{leads.map(leadRow)}</ul>
        </>
      ) : (
        <p className="admin-publish__empty">No leads yet.</p>
      );
    }
    if (stage === 'requests') {
      return pending.length ? (
        <ul className="admin-churches__list">{pending.map(requestRow)}</ul>
      ) : (
        <p className="admin-publish__empty">No requests waiting.</p>
      );
    }
    const list = byStage[stage];
    if (list.length) return <ul className="admin-churches__list">{list.map(churchRow)}</ul>;
    return (
      <p className="admin-publish__empty">
        {stage === 'pilot' ? 'No church is in a pilot.' : stage === 'paid' ? 'No church has paid yet.' : 'No church has ended.'}
      </p>
    );
  };

  const searchResults = () => {
    const q = query.trim();
    const foundChurches = churchList.filter((c) => churchMatches(q, c));
    const foundRequests = pending.filter((r) => applicationMatches(q, r));
    const foundLeads = leads.filter((r) => leadMatches(q, r));
    if (!foundChurches.length && !foundRequests.length && !foundLeads.length) {
      return <p className="admin-publish__empty">Nothing matches “{q}”.</p>;
    }
    return (
      <div className="admin-churches__stack">
        {foundChurches.length ? (
          <>
            <h3 className="admin-churches__h3">Churches</h3>
            <ul className="admin-churches__list">{foundChurches.map(churchRow)}</ul>
          </>
        ) : null}
        {foundRequests.length ? (
          <>
            <h3 className="admin-churches__h3">Requests</h3>
            <ul className="admin-churches__list">{foundRequests.map(requestRow)}</ul>
          </>
        ) : null}
        {foundLeads.length ? (
          <>
            <h3 className="admin-churches__h3">Leads</h3>
            <ul className="admin-churches__list">{foundLeads.map(leadRow)}</ul>
          </>
        ) : null}
      </div>
    );
  };

  return (
    <div className="admin-churches">
      <div className="admin-churches__toolbar">
        <label className="admin-churches__search">
          <span className="sr-only">Search churches</span>
          <input
            type="search"
            className="admin-publish__input"
            placeholder="Search church, city, or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="admin-action-btn"
          onClick={() => {
            setAddPick(null);
            setAddOpen(true);
          }}
        >
          Add a church
        </button>
      </div>

      {searching ? (
        <section aria-label="Search results">{searchResults()}</section>
      ) : (
        <>
          <section className="admin-churches__panel" aria-labelledby="admin-churches-needs-you">
            <header className="admin-churches__panel-head">
              <h2 id="admin-churches-needs-you" className="admin-churches__h2">
                Needs you
              </h2>
              <span className="admin-churches__muted">
                {loading
                  ? 'Loading…'
                  : todo.length === 0
                    ? 'All clear'
                    : `${todo.length} ${todo.length === 1 ? 'thing' : 'things'}, oldest first`}
              </span>
            </header>
            {churches.isError || applications.isError ? (
              <p className="admin-publish__message admin-publish__message--error admin-churches__pad">
                Some of this didn’t load. Try again in a moment.
              </p>
            ) : null}
            {!loading && todo.length === 0 ? (
              <p className="admin-churches__pad admin-churches__muted">
                Nothing is waiting on you. A note on a church’s page clears its check-in for two weeks.
              </p>
            ) : (
              <ul className="admin-churches__list admin-churches__list--ruled">{todo.map(renderTodo)}</ul>
            )}
          </section>

          <section className="admin-churches__stack" aria-labelledby="admin-churches-every">
            <h2 id="admin-churches-every" className="admin-churches__h2">
              Every church, by where it is
            </h2>
            <div className="admin-churches__stages" role="tablist" aria-label="Stage">
              {STAGES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={stage === s.key}
                  className="admin-churches__stage"
                  data-active={stage === s.key ? 'true' : 'false'}
                  onClick={() => setStage(s.key)}
                >
                  <span className="admin-churches__stage-count">{counts[s.key]}</span>
                  <span className="admin-churches__stage-label">{s.label}</span>
                </button>
              ))}
            </div>
            <div role="tabpanel">{stageList()}</div>
          </section>

          <details
            className="admin-churches__register"
            open={decidedOpen}
            onToggle={(e) => setDecidedOpen((e.target as HTMLDetailsElement).open)}
          >
            <summary>
              <span className="admin-publish__space-title">Decided requests</span>
              <span className="admin-publish__space-meta">Approved and declined, newest first.</span>
            </summary>
            {decidedOpen ? <DecidedRequests /> : null}
          </details>
        </>
      )}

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

      <AdminDialog
        open={Boolean(approving)}
        title={approving ? `Approve ${approving.name}?` : 'Approve'}
        description="This creates its Clerk organization with the applicant as admin, starts a 30-day pilot, adds service times from the directory, and connects everyone who already picked it."
        confirmLabel="Approve"
        busy={decide.isPending}
        onConfirm={confirmApprove}
        onClose={() => setApproving(null)}
      />

      <AdminDialog
        open={Boolean(declining)}
        title={declining ? `Decline ${declining.name}?` : 'Decline'}
        description="The applicant sees that it was declined, with your note if you write one."
        confirmLabel="Decline"
        destructive
        busy={decide.isPending}
        onConfirm={confirmDecline}
        onClose={() => {
          setDeclining(null);
          setDeclineNote('');
        }}
      >
        <label className="admin-publish__field">
          <span className="admin-publish__label">Note for the applicant (optional)</span>
          <textarea
            className="admin-publish__input admin-churches__textarea"
            rows={3}
            value={declineNote}
            maxLength={500}
            onChange={(e) => setDeclineNote(e.target.value)}
          />
        </label>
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
