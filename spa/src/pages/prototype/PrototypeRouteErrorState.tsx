import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { isDedicatedPrototypeHost, prototypeHomeRouteTo } from '@/lib/prototype-path';
import { reportRouteBoundaryError } from '@/utils/diagnostics-client';
import { isChunkLoadError, isStaleBuild } from '@/utils/build-freshness';
import { reloadPrototypeAfterUpdate } from '@/utils/prototype-app-update-notice';
import PrototypeMainPaneShell from './PrototypeMainPaneShell';
import PrototypePaneEmptyState from './PrototypePaneEmptyState';
import PrototypeSupportSheet from './PrototypeSupportSheet';

type Props = {
  error: unknown;
  reset: () => void;
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

export default function PrototypeRouteErrorState({ error, reset }: Props) {
  const navigate = useNavigate();
  const reportedRef = useRef(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [staleBuild, setStaleBuild] = useState(false);
  // A chunk that failed to download cannot be retried in place: the browser remembers the
  // failure until a reload, even when the file is being served fine.
  const chunkFailed = isChunkLoadError(error);

  /*
   * Ask whether this bundle is still the deployed one before blaming the code.
   *
   * A crash in a client the deploy has moved on from is not a bug the reader can help with by
   * filing it, and "Try again" re-renders the same stale component. Reloading is the actual
   * fix, so offer that instead. The answer also rides along on the report, so the admin list
   * can tell a skew crash from a real one rather than showing both as the same mystery.
   */
  useEffect(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    let cancelled = false;
    void isStaleBuild().then((stale) => {
      if (!cancelled && stale) setStaleBuild(true);
      reportRouteBoundaryError(
        error,
        stale || chunkFailed ? { ...(stale ? { staleBuild: true } : {}), ...(chunkFailed ? { chunkLoad: true } : {}) } : null,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [error]);

  const detail = errorMessage(error);

  if (staleBuild || chunkFailed) {
    const stalePane = (
      <PrototypePaneEmptyState
        className="proto-editor-empty-state--route-error"
        role="alert"
        title={staleBuild ? 'Harvous was updated' : 'Part of Harvous didn\u2019t load'}
        description={
          <p className="proto-editor-empty-state__line">
            {staleBuild
              ? 'This tab is still running an older version. Reload to pick up the latest.'
              : 'The connection dropped while it was loading. Reload to fetch it again.'}
          </p>
        }
        action={{ label: 'Reload', onClick: reloadPrototypeAfterUpdate }}
      />
    );
    return isDedicatedPrototypeHost() ? (
      <PrototypeMainPaneShell>{stalePane}</PrototypeMainPaneShell>
    ) : (
      <div className="page-flex-column">
        <div className="page-flex-column__main proto-route-error-host">{stalePane}</div>
      </div>
    );
  }

  const pane = (
    <>
      <PrototypePaneEmptyState
        className="proto-editor-empty-state--route-error"
        role="alert"
        leading={
          <div className="proto-detail-card proto-pane-empty-state__error-card">
            <Icon name="circle-exclamation" size={18} className="proto-detail-card__icon" aria-hidden />
            <p className="pds-list-preview proto-detail-card__text">{detail}</p>
          </div>
        }
        title="Something went wrong"
        description={
          <p className="proto-editor-empty-state__line">
            We&apos;ve noted this error and sent this anonymously to us to help fix ASAP.
          </p>
        }
        action={{ label: 'Try again', onClick: reset }}
        secondaryAction={{ label: 'Get support', onClick: () => setSupportOpen(true) }}
        tertiaryAction={{
          label: 'Go to Home',
          onClick: () => {
            void navigate({ to: prototypeHomeRouteTo() });
          },
        }}
      />
      <PrototypeSupportSheet open={supportOpen} onClose={() => setSupportOpen(false)} initialTopic="Bug" />
    </>
  );

  if (isDedicatedPrototypeHost()) {
    return <PrototypeMainPaneShell>{pane}</PrototypeMainPaneShell>;
  }

  return (
    <div className="page-flex-column">
      <div className="page-flex-column__main proto-route-error-host">{pane}</div>
    </div>
  );
}
