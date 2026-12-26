import { useEffect, useId, useRef, type ReactNode } from 'react';
import '@/styles/admin-churches.css';

/**
 * A small centred dialog for the admin pages, in place of window.confirm / window.prompt.
 * Built on the native <dialog> so focus moves in, stays in, Escape closes, and focus returns to
 * whatever opened it, without a portal or a positioning hook.
 */
export default function AdminDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  confirmDisabled = false,
  destructive = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Omit for a dialog whose body has its own buttons. */
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  /** Ending, clearing, deactivating: the confirm reads as a plain button, not the blue one. */
  destructive?: boolean;
  onConfirm?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close?.();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="admin-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> itself.
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      {open ? (
        <form
          className="admin-dialog__body"
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !confirmDisabled) onConfirm?.();
          }}
        >
          <h2 id={titleId} className="admin-dialog__title">
            {title}
          </h2>
          {description ? (
            <p id={descId} className="admin-dialog__desc">
              {description}
            </p>
          ) : null}
          {children}
          <div className="admin-dialog__actions">
            <button type="button" className="admin-action-btn" onClick={onClose} disabled={busy}>
              {confirmLabel ? cancelLabel : 'Close'}
            </button>
            {confirmLabel ? (
              <button
                type="submit"
                className={`admin-action-btn ${destructive ? 'admin-action-btn--emphasis' : 'admin-action-btn--primary'}`}
                disabled={busy || confirmDisabled}
              >
                {busy ? 'Working…' : confirmLabel}
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
