/**
 * Admin › Emails: what is being written, what went out, and a copy of either to begin from. The open
 * email is `?email=`, so Back returns to the list. Picked by Derek 2027-01-01 (canvas "Which email
 * brings someone back?", page "The builder").
 */
import { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import AdminShell from '@/components/react/AdminShell';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { EMAIL_STATE, useAdminEmail, useAdminEmails, useDeleteEmail, useNewEmail, type AdminEmailRow } from '@/hooks/queries/useAdminEmails';
import { useHarvousAdminCheck } from '@/hooks/queries/useVotdPreview';
import { prototypeAdminEmailsRouteTo } from '@/lib/prototype-path';
import { toast } from '@/utils/toast';
import '@/styles/admin-emails.css';

const EmailBuilder = lazy(() => import('@/components/react/admin-emails/EmailBuilder'));

const SECONDARY = 'proto-settings-btn proto-settings-btn--secondary';
const SHOW = [['all', 'All'], ['draft', 'Drafts'], ['sent', 'Sent']] as const;
const say = (error: unknown) => toast.error(error instanceof Error ? error.message : 'That didn’t work');
const moment = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function Row({ email, onOpen, onDuplicate, busy }: { email: AdminEmailRow; onOpen: () => void; onDuplicate: () => void; busy: boolean }) {
  const remove = useDeleteEmail();
  const [sure, setSure] = useState(false);
  const draft = email.status === 'draft';
  const people = `${(email.sentTo ?? 0).toLocaleString()} ${email.sentTo === 1 ? 'person' : 'people'}`;
  const about = {
    draft: `Changed ${day(email.updatedAt)}`,
    preparing: 'Getting ready',
    scheduled: `Goes to ${people} ${email.sendAt ? moment(email.sendAt) : 'soon'}`,
    sent: `Sent ${email.sentAt ? `${day(email.sentAt)} ` : ''}to ${people} · ${email.opens.toLocaleString()} opens · ${email.presses.toLocaleString()} button presses`,
  }[email.status];
  return (
    <li>
      <img src={`/images/email/${email.picture}.jpg`} alt="" width={96} height={42} loading="lazy" />
      <button type="button" className="admin-emails__open" onClick={onOpen}>
        <strong>{email.subject || 'No subject yet'}</strong>
        <span className="admin-emails__quiet">
          {about}
        </span>
      </button>
      <span className="admin-emails__state" data-state={email.status}>{EMAIL_STATE[email.status]}</span>
      <div className="admin-emails__row">
        {!draft ? null : (
          <button
            type="button"
            className={SECONDARY}
            disabled={remove.isPending}
            onBlur={() => setSure(false)}
            onClick={() => (sure ? remove.mutate(email.id, { onError: say }) : setSure(true))}
          >
            {sure ? 'Really delete?' : 'Delete'}
          </button>
        )}
        <button type="button" className={SECONDARY} disabled={busy} onClick={onDuplicate}>Duplicate</button>
      </div>
    </li>
  );
}

function List({ open }: { open: (id: string) => void }) {
  const [show, setShow] = useState<(typeof SHOW)[number][0]>('all');
  const list = useAdminEmails();
  const create = useNewEmail();
  const start = (from: string) => create.mutate(from, { onSuccess: (email) => open(email.id), onError: say });
  const emails = list.data?.emails ?? [];
  const shown = emails.filter((email) => show === 'all' || (show === 'sent' ? email.status !== 'draft' : email.status === show));

  return (
    <div className="admin-emails">
      <section>
        <h2 className="pds-title">Write an email</h2>
        <div className="admin-emails__starters">
          {EMAIL_STARTERS.map((starter) => (
            <button key={starter.id} type="button" disabled={create.isPending} onClick={() => start(starter.id)}>
              <img src={`/images/email/${starter.picture}.jpg`} alt="" width={240} height={104} />
              <strong>{starter.name}</strong>
            </button>
          ))}
        </div>
      </section>
      <section>
        <div className="proto-chip-bar" role="group" aria-label="Show">
          {SHOW.map(([key, name]) => (
            <button key={key} type="button" aria-pressed={show === key} className={`proto-chip${show === key ? ' proto-chip--selected' : ''}`} onClick={() => setShow(key)}>{name}</button>
          ))}
        </div>
        {list.isError ? <p className="admin-emails__quiet" role="alert">{list.error.message}</p> : null}
        {list.isLoading ? <p className="admin-emails__quiet">Loading…</p> : null}
        {list.data && !shown.length ? <p className="admin-emails__quiet">{show === 'sent' ? 'Nothing has been sent from Harvous yet.' : 'No emails yet. Pick one above to begin.'}</p> : null}
        <ul className="admin-emails__list">
          {shown.map((email) => (
            <Row key={email.id} email={email} busy={create.isPending} onOpen={() => open(email.id)} onDuplicate={() => start(email.id)} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function Open({ id, open, close }: { id: string; open: (id: string) => void; close: () => void }) {
  const email = useAdminEmail(id);
  const create = useNewEmail();
  if (email.isError) return <p className="admin-emails__quiet" role="alert">{email.error.message}</p>;
  if (!email.data) return <p className="admin-emails__quiet">Loading…</p>;
  return (
    <Suspense fallback={<p className="admin-emails__quiet">Loading…</p>}>
      <EmailBuilder key={`${id}${email.data.status === 'draft'}`} email={email.data} onClose={close} onDuplicate={() => create.mutate(id, { onSuccess: (copy) => open(copy.id), onError: say })} />
    </Suspense>
  );
}

export default function AdminEmailsPage() {
  const admin = useHarvousAdminCheck();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { email: id } = useSearch({ strict: false }) as { email?: string };
  const show = (email?: string) => {
    void navigate({ to: prototypeAdminEmailsRouteTo(), search: email ? { email } : {} } as never);
    if (!email) setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['admin', 'emails', 'list'] }), 600);
  };

  if (admin.isLoading) return <AdminShell title="Emails"><p className="admin-emails__quiet">Loading…</p></AdminShell>;
  if (!admin.data?.isAdmin) return <AdminShell title="Emails"><p className="admin-emails__quiet">This page is for Harvous admins.</p></AdminShell>;
  if (!id) return <AdminShell title="Emails"><List open={show} /></AdminShell>;
  return (
    <div className="admin-page">
      <div className="admin-page__content-wrap">
        <article className="admin-page__paper admin-emails__paper"><Open id={id} open={show} close={() => show()} /></article>
      </div>
    </div>
  );
}
