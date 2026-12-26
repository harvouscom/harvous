/**
 * /admin/churches/<id>: one church's own page (option C of the canvas "How the church admin
 * should work"). Is it being used, its plan and invoices, channels, staff, details, and on the
 * side the concierge's notes and the church's history.
 *
 * Every step that changes a church asks in an AdminDialog, never window.confirm / prompt.
 */
import { useState, type MouseEvent } from 'react';
import {
  useAdminChurchDetail,
  useAddChurchNote,
  useAddChurchInvoice,
  useSetChurchInvoicePaid,
  useSetChurchActive,
  useSetChurchPilot,
  useSetChurchManualBilling,
  useSyncChurchStaff,
} from '@/hooks/queries/useAdminChurches';
import AdminDialog from './AdminDialog';
import { EditChurchDetailsForm } from './admin-churches/forms';
import {
  ATTENTION_LABEL,
  churchHistory,
  churchLocation,
  daysAgo,
  formatDay,
  formatMoney,
  planLabel,
  staffMailto,
} from './admin-churches/church-admin-view';
import '@/styles/admin-usage.css';
import '@/styles/admin-publish.css';
import '@/styles/admin-churches.css';

type Confirm = 'end-pilot' | 'mark-paid' | 'clear-paid' | 'deactivate' | 'reactivate' | null;

function copy(text: string, label: string) {
  void navigator.clipboard.writeText(text).then(
    () => window.toast?.success(`${label} copied`),
    () => window.toast?.error('Could not copy'),
  );
}

const today = () => new Date().toISOString().slice(0, 10);

export default function AdminChurchDetail({
  churchId,
  listHref,
  onBack,
}: {
  churchId: string;
  listHref: string;
  onBack: () => void;
}) {
  const detail = useAdminChurchDetail(churchId);
  const addNote = useAddChurchNote(churchId);
  const addInvoice = useAddChurchInvoice(churchId);
  const setInvoicePaid = useSetChurchInvoicePaid(churchId);
  const setActive = useSetChurchActive(churchId);
  const setPilot = useSetChurchPilot(churchId);
  const setManualBilling = useSetChurchManualBilling(churchId);
  const sync = useSyncChurchStaff(churchId);

  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendDays, setExtendDays] = useState(30);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoice, setInvoice] = useState({ amount: '', reference: '', sentAt: today(), coversUntil: '', paid: false, markChurchPaid: true });
  const [syncWarnings, setSyncWarnings] = useState<string[] | null>(null);

  const back = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onBack();
  };

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="admin-churches__crumb">
      <a href={listHref} onClick={back}>
        Churches
      </a>
      <span aria-hidden> › </span>
      <span>{detail.data?.church.name ?? '…'}</span>
    </nav>
  );

  if (detail.isLoading) {
    return (
      <div className="admin-churches">
        {breadcrumb}
        <p className="admin-churches__muted">Loading…</p>
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="admin-churches">
        {breadcrumb}
        <p className="admin-publish__message admin-publish__message--error">
          {(detail.error as Error | null)?.message === 'Church not found' ? 'There is no church here.' : 'This church didn’t load.'}
        </p>
      </div>
    );
  }

  const { church, sponsorship, joinUrl, channels, groups, staff, staffError, notes, invoices, applications } = detail.data;
  const h = church.health;
  const now = Date.now();
  const location = churchLocation(church);
  const mailto = staffMailto(church.name, staff.map((s) => s.email));
  const history = churchHistory({ church, applications, notes, invoices, now });
  const polarBilled = Boolean(church.billingSubscriptionId);
  const manualPaid = church.billingPlan && church.billingStatus === 'manual';

  const toastError = (err: Error) => window.toast?.error(err.message);

  const saveNote = () => {
    const body = note.trim();
    if (!body) return;
    addNote.mutate(body, {
      onSuccess: () => {
        setNote('');
        window.toast?.success('Note saved');
      },
      onError: toastError,
    });
  };

  const runConfirm = () => {
    const done = () => setConfirm(null);
    switch (confirm) {
      case 'end-pilot':
        setPilot.mutate(null, { onSuccess: () => { done(); window.toast?.success('Pilot ended'); }, onError: toastError });
        break;
      case 'mark-paid':
        setManualBilling.mutate(true, { onSuccess: () => { done(); window.toast?.success('Marked as paid'); }, onError: toastError });
        break;
      case 'clear-paid':
        setManualBilling.mutate(false, { onSuccess: () => { done(); window.toast?.success('Manual plan cleared'); }, onError: toastError });
        break;
      case 'deactivate':
      case 'reactivate':
        setActive.mutate(confirm === 'reactivate', {
          onSuccess: () => { done(); window.toast?.success(confirm === 'reactivate' ? 'Church reactivated' : 'Church deactivated'); },
          onError: toastError,
        });
        break;
      default:
        break;
    }
  };

  const confirmCopy: Record<Exclude<Confirm, null>, { title: string; description: string; label: string; destructive?: boolean }> = {
    'end-pilot': {
      title: `End the pilot for ${church.name} now?`,
      description: 'Staff can’t post, scheduled posts hold, and follows pause. Everything published stays readable.',
      label: 'End pilot',
      destructive: true,
    },
    'mark-paid': {
      title: `Mark ${church.name} as paid?`,
      description: 'For a church that pays by invoice. It stays able to post until you clear this.',
      label: 'Mark paid',
    },
    'clear-paid': {
      title: `Clear the manual plan for ${church.name}?`,
      description: 'Staff can’t post unless a pilot is running.',
      label: 'Clear plan',
      destructive: true,
    },
    deactivate: {
      title: `Deactivate ${church.name}?`,
      description: 'Its church features switch off. Spaces and everything published are left as they are.',
      label: 'Deactivate',
      destructive: true,
    },
    reactivate: {
      title: `Reactivate ${church.name}?`,
      description: 'Its church features switch back on.',
      label: 'Reactivate',
    },
  };
  const confirmBusy = setPilot.isPending || setManualBilling.isPending || setActive.isPending;

  const onExtend = () => {
    setPilot.mutate(extendDays, {
      onSuccess: () => {
        setExtendOpen(false);
        window.toast?.success(`Pilot extended by ${extendDays} days`);
      },
      onError: toastError,
    });
  };

  const onRecordInvoice = () => {
    addInvoice.mutate(
      {
        amount: invoice.amount,
        reference: invoice.reference || undefined,
        sentAt: invoice.sentAt || undefined,
        coversUntil: invoice.coversUntil || null,
        paidAt: invoice.paid ? today() : null,
      },
      {
        onSuccess: () => {
          const alsoPaid = invoice.paid && invoice.markChurchPaid && !church.billingPlan && !polarBilled;
          setInvoiceOpen(false);
          setInvoice({ amount: '', reference: '', sentAt: today(), coversUntil: '', paid: false, markChurchPaid: true });
          if (alsoPaid) {
            setManualBilling.mutate(true, {
              onSuccess: () => window.toast?.success('Invoice recorded and church marked paid'),
              onError: toastError,
            });
          } else {
            window.toast?.success('Invoice recorded');
          }
        },
        onError: toastError,
      },
    );
  };

  const onSync = () => {
    sync.mutate(undefined, {
      onSuccess: (data) => {
        window.toast?.success(`Synced ${data.staffCount} staff`);
        setSyncWarnings(data.warnings.length ? data.warnings : null);
      },
      onError: (err) => {
        toastError(err);
        setSyncWarnings([err.message]);
      },
    });
  };

  const planSentence =
    sponsorship.state === 'paid'
      ? manualPaid
        ? 'Paid by invoice. Staff can post until you clear this.'
        : 'Paid through Polar. Change the plan in Polar.'
      : sponsorship.state === 'pilot'
        ? `Pilot until ${formatDay(sponsorship.pilotUntil, { weekday: 'short' })}. Staff can post while it runs; after it, posts hold and everything published stays readable.`
        : 'The plan has ended. Staff can’t post; everything published stays readable.';

  const tile = (value: string | number, label: string) => (
    <div className="admin-churches__tile">
      <span className="admin-churches__tile-value">{value}</span>
      <span className="admin-churches__muted">{label}</span>
    </div>
  );

  return (
    <div className="admin-churches">
      {breadcrumb}

      <header className="admin-churches__church-head">
        <div className="admin-churches__church-title">
          <h1 className="pds-title-xl admin-page__title admin-churches__h1">{church.name}</h1>
          <div className="admin-churches__chips">
            <span className="admin-publish__badge">{planLabel(church, now)}</span>
            {(church.attention ?? []).map((reason) => (
              <span key={reason} className="admin-publish__badge">
                {ATTENTION_LABEL[reason]}
              </span>
            ))}
            <span className="admin-churches__muted">
              {[location, church.hmcChurchId ? 'in Here’s My Church' : 'not in the directory'].filter(Boolean).join(' · ')}
            </span>
          </div>
        </div>
        <div className="admin-churches__actions">
          {joinUrl ? (
            <button type="button" className="admin-action-btn" onClick={() => copy(joinUrl, 'Join link')}>
              Copy join link
            </button>
          ) : null}
          {mailto ? (
            <a className="admin-action-btn admin-action-btn--primary" href={mailto}>
              Email staff
            </a>
          ) : null}
        </div>
      </header>

      <div className="admin-churches__church-body">
        <div className="admin-churches__church-main">
          <section className="admin-churches__stack" aria-labelledby="ch-usage">
            <h3 id="ch-usage" className="admin-churches__h3">Is it being used?</h3>
            {h ? (
              <div className="admin-churches__tiles">
                {tile(h.connectedCount, 'people connected')}
                {tile(h.joinedByLinkCount, 'joined by link')}
                {tile(h.channelCount, h.channelCount === 1 ? 'channel' : 'channels')}
                {tile(h.lastPostAt ? (daysAgo(h.lastPostAt, now) ?? '') : 'Never', 'last post')}
                {tile(h.serviceTimeCount, h.serviceTimeCount === 1 ? 'service time' : 'service times')}
                {tile(h.inReviewCount, 'waiting for review')}
              </div>
            ) : (
              <p className="admin-churches__muted">No numbers yet.</p>
            )}
          </section>

          <section className="admin-churches__stack" aria-labelledby="ch-plan">
            <div className="admin-churches__section-head">
              <h3 id="ch-plan" className="admin-churches__h3">Plan and invoices</h3>
              <div className="admin-churches__actions">
                {!church.billingPlan ? (
                  <button type="button" className="admin-action-btn" onClick={() => setExtendOpen(true)}>
                    {sponsorship.state === 'pilot' ? 'Extend pilot…' : 'Start a pilot…'}
                  </button>
                ) : null}
                {!polarBilled ? (
                  <button type="button" className="admin-action-btn" onClick={() => setInvoiceOpen(true)}>
                    Record invoice…
                  </button>
                ) : null}
              </div>
            </div>
            <p className="admin-churches__body">{planSentence}</p>
            {invoices.length ? (
              <div className="admin-churches__table-wrap">
                <table className="admin-churches__table">
                  <thead>
                    <tr>
                      <th scope="col">Invoice</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Sent</th>
                      <th scope="col">Covers until</th>
                      <th scope="col">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td>{inv.reference || '—'}</td>
                        <td>{formatMoney(inv.amountCents)}</td>
                        <td>{formatDay(inv.sentAt)}</td>
                        <td>{inv.coversUntil ? formatDay(inv.coversUntil) : '—'}</td>
                        <td>
                          {inv.paidAt ? (
                            formatDay(inv.paidAt)
                          ) : (
                            <button
                              type="button"
                              className="admin-action-btn"
                              disabled={setInvoicePaid.isPending}
                              onClick={() =>
                                setInvoicePaid.mutate(
                                  { invoiceId: inv.id, paid: true },
                                  { onSuccess: () => window.toast?.success('Marked paid'), onError: toastError },
                                )
                              }
                            >
                              Mark paid
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="admin-churches__muted">No invoices yet.</p>
            )}
            <div className="admin-churches__actions admin-churches__actions--start">
              {sponsorship.state === 'pilot' ? (
                <button type="button" className="admin-action-btn" onClick={() => setConfirm('end-pilot')}>
                  End pilot
                </button>
              ) : null}
              {!church.billingPlan ? (
                <button type="button" className="admin-action-btn" onClick={() => setConfirm('mark-paid')}>
                  Mark paid (invoice)
                </button>
              ) : null}
              {manualPaid ? (
                <button type="button" className="admin-action-btn" onClick={() => setConfirm('clear-paid')}>
                  Clear manual plan
                </button>
              ) : null}
            </div>
          </section>

          <section className="admin-churches__stack" aria-labelledby="ch-channels">
            <h3 id="ch-channels" className="admin-churches__h3">Channels</h3>
            {channels.length ? (
              <ul className="admin-churches__plain-list">
                {channels.map((ch) => (
                  <li key={ch.id}>{ch.title}</li>
                ))}
              </ul>
            ) : (
              <p className="admin-churches__muted">No channels yet.</p>
            )}
            {groups ? <p className="admin-churches__muted">{groups === 1 ? '1 group' : `${groups} groups`} as well.</p> : null}
          </section>

          <section className="admin-churches__stack" aria-labelledby="ch-staff">
            <div className="admin-churches__section-head">
              <h3 id="ch-staff" className="admin-churches__h3">Staff</h3>
              <div className="admin-churches__actions">
                <button type="button" className="admin-action-btn" onClick={onSync} disabled={sync.isPending || !church.isActive}>
                  {sync.isPending ? 'Syncing…' : 'Sync staff'}
                </button>
              </div>
            </div>
            {staffError ? <p className="admin-publish__message admin-publish__message--error">{staffError}</p> : null}
            {staff.length ? (
              <ul className="admin-churches__list">
                {staff.map((person) => (
                  <li key={person.userId} className="admin-churches__person">
                    <span className="admin-churches__todo-main">
                      <span className="admin-churches__todo-title">{person.name ?? 'No name yet'}</span>
                      <span className="admin-churches__meta">
                        {[person.role.replace(/^org:/, ''), person.email].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {person.email ? (
                      <button type="button" className="admin-action-btn" onClick={() => copy(person.email!, 'Email')}>
                        Copy email
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : !staffError ? (
              <p className="admin-churches__muted">No staff in its Clerk organization yet.</p>
            ) : null}
            <p className="admin-churches__muted">{staff.length} of 20 staff seats used.</p>
            {syncWarnings ? (
              <ul className="admin-churches__warnings">
                {syncWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="admin-churches__stack" aria-labelledby="ch-details">
            <div className="admin-churches__section-head">
              <h3 id="ch-details" className="admin-churches__h3">Church details</h3>
              <div className="admin-churches__actions">
                <button type="button" className="admin-action-btn" onClick={() => copy(church.orgId, 'Clerk org id')}>
                  Copy Clerk org id
                </button>
                <button
                  type="button"
                  className="admin-action-btn"
                  onClick={() => setConfirm(church.isActive ? 'deactivate' : 'reactivate')}
                >
                  {church.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </div>
            <EditChurchDetailsForm church={church} />
          </section>
        </div>

        <aside className="admin-churches__church-side" aria-labelledby="ch-notes">
          <h3 id="ch-notes" className="admin-churches__h3">Notes and history</h3>
          <form
            className="admin-churches__stack"
            onSubmit={(e) => {
              e.preventDefault();
              saveNote();
            }}
          >
            <label className="admin-publish__field">
              <span className="admin-publish__label">Note for yourself</span>
              <textarea
                className="admin-publish__input admin-churches__textarea"
                rows={3}
                maxLength={2000}
                placeholder="Checked in about Christmas Eve…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="admin-churches__actions admin-churches__actions--end">
              <button
                type="submit"
                className="admin-action-btn admin-action-btn--primary"
                disabled={!note.trim() || addNote.isPending}
              >
                {addNote.isPending ? 'Saving…' : 'Save note'}
              </button>
            </div>
            <p className="admin-churches__muted">A note clears this church’s check-in from Needs you for two weeks.</p>
          </form>
          <ol className="admin-churches__history">
            {history.map((event) => (
              <li key={event.key} data-note={event.note ? 'true' : undefined} data-future={event.future ? 'true' : undefined}>
                <span className="admin-churches__history-when">{formatDay(event.at)}</span>
                <span className="admin-churches__history-what">{event.text}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>

      {confirm ? (
        <AdminDialog
          open
          title={confirmCopy[confirm].title}
          description={confirmCopy[confirm].description}
          confirmLabel={confirmCopy[confirm].label}
          destructive={confirmCopy[confirm].destructive}
          busy={confirmBusy}
          onConfirm={runConfirm}
          onClose={() => setConfirm(null)}
        />
      ) : null}

      <AdminDialog
        open={extendOpen}
        title={sponsorship.state === 'pilot' ? 'Extend the pilot' : 'Start a pilot'}
        description={
          sponsorship.state === 'pilot'
            ? `It runs until ${formatDay(sponsorship.pilotUntil)} now. The days are added to that.`
            : 'The pilot starts today.'
        }
        confirmLabel={sponsorship.state === 'pilot' ? 'Extend' : 'Start pilot'}
        busy={setPilot.isPending}
        onConfirm={onExtend}
        onClose={() => setExtendOpen(false)}
      >
        <fieldset className="admin-churches__choices">
          <legend className="sr-only">How long</legend>
          {[30, 60, 90].map((days) => (
            <label key={days} className="admin-churches__choice">
              <input type="radio" name="extend-days" checked={extendDays === days} onChange={() => setExtendDays(days)} />
              <span>{days} days</span>
            </label>
          ))}
        </fieldset>
      </AdminDialog>

      <AdminDialog
        open={invoiceOpen}
        title="Record an invoice"
        description="A record for you. Nothing is sent or charged from here."
        confirmLabel="Record invoice"
        busy={addInvoice.isPending}
        confirmDisabled={!invoice.amount.trim()}
        onConfirm={onRecordInvoice}
        onClose={() => setInvoiceOpen(false)}
      >
        <div className="admin-churches__form-grid">
          <label className="admin-publish__field">
            <span className="admin-publish__label">Amount (USD)</span>
            <input
              className="admin-publish__input"
              inputMode="decimal"
              placeholder="480"
              value={invoice.amount}
              onChange={(e) => setInvoice({ ...invoice, amount: e.target.value })}
              required
            />
          </label>
          <label className="admin-publish__field">
            <span className="admin-publish__label">Invoice number or note</span>
            <input
              className="admin-publish__input"
              maxLength={120}
              value={invoice.reference}
              onChange={(e) => setInvoice({ ...invoice, reference: e.target.value })}
            />
          </label>
          <label className="admin-publish__field">
            <span className="admin-publish__label">Sent</span>
            <input
              className="admin-publish__input"
              type="date"
              value={invoice.sentAt}
              onChange={(e) => setInvoice({ ...invoice, sentAt: e.target.value })}
            />
          </label>
          <label className="admin-publish__field">
            <span className="admin-publish__label">Covers until</span>
            <input
              className="admin-publish__input"
              type="date"
              value={invoice.coversUntil}
              onChange={(e) => setInvoice({ ...invoice, coversUntil: e.target.value })}
            />
          </label>
        </div>
        <label className="admin-publish__checkbox-row">
          <input type="checkbox" checked={invoice.paid} onChange={(e) => setInvoice({ ...invoice, paid: e.target.checked })} />
          Already paid
        </label>
        {invoice.paid && !church.billingPlan ? (
          <label className="admin-publish__checkbox-row">
            <input
              type="checkbox"
              checked={invoice.markChurchPaid}
              onChange={(e) => setInvoice({ ...invoice, markChurchPaid: e.target.checked })}
            />
            Also mark the church as paid, so staff keep posting after the pilot
          </label>
        ) : null}
      </AdminDialog>
    </div>
  );
}
