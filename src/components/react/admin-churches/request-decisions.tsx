/**
 * Approve and decline for a church's request, shared by the Churches page and the admin inbox:
 * the buttons for one request, and the two confirm dialogs they open.
 */
import { useState, type ReactNode } from 'react';
import {
  useDecideChurchApplication,
  type AdminChurchApplication,
} from '@/hooks/queries/useAdminChurches';
import AdminDialog from '../AdminDialog';
import { setupMailto } from './church-admin-view';

export function useRequestDecisions(): {
  actions: (row: AdminChurchApplication) => ReactNode;
  dialogs: ReactNode;
} {
  const decide = useDecideChurchApplication();
  const [approving, setApproving] = useState<AdminChurchApplication | null>(null);
  const [declining, setDeclining] = useState<AdminChurchApplication | null>(null);
  const [declineNote, setDeclineNote] = useState('');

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

  const actions = (row: AdminChurchApplication) => (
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

  const dialogs = (
    <>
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
    </>
  );

  return { actions, dialogs };
}
