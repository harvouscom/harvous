/**
 * From Harvous 3 to 4: the 3 becomes a 4 on the same paper people sign in on, with their own newest
 * notes behind it, then one question about signing in from now on.
 *
 * What it says about notebooks and a shelf is only true once those are in the app, so the two are
 * switched on together (docs/CLERK_EXIT.md).
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appVersion } from '@/utils/app-version';
import { useProtoDialogFocus } from '../../hooks/useProtoDialogFocus';
import { useReleaseNotesUrl } from '../../hooks/useReleaseNotesUrl';
import { AskNextTime, PickPassword } from '../paper-sign-in/NextTime';
import PaperStage from '../paper-sign-in/PaperStage';
import { SAMPLE_PAGES, type PageSet } from '../paper-sign-in/pages';
import { Button, Heading, Lead } from '../paper-sign-in/parts';
import Harvous4Numeral from './Harvous4Numeral';
import { setAppUpdateToastHold } from './welcome3-bridge';

interface Props {
  /** Their newest notes, or null when they haven't written any yet. */
  own: PageSet | null;
  email: string;
  onDone: () => void;
}

export default function PrototypeWelcome4Sheet({ own, email, onDone }: Props) {
  const [step, setStep] = useState<'four' | 'ask' | 'password'>('four');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const releaseNotesUrl = useReleaseNotesUrl(appVersion());
  useProtoDialogFocus({ open: true, dialogRef, onDismiss: onDone, restoreFocus: false });

  // The "reload to update" prompt waits its turn, as it does for the Harvous 3 welcome.
  useEffect(() => {
    setAppUpdateToastHold(true);
    return () => setAppUpdateToastHold(false);
  }, []);

  return createPortal(
    <div ref={dialogRef} className="paper-opening" role="dialog" aria-modal="true" aria-label="Harvous 4">
      <PaperStage step={step} pages={own ?? SAMPLE_PAGES} tall={step !== 'password'}>
        {step === 'four' ? (
          <div className="paper-four">
            <Harvous4Numeral from3 />
            <div className="paper-four__words paper-four__arrives">
              <Heading>Harvous 4 is here.</Heading>
              <Lead>
                {own
                  ? 'Every note, highlight and thread is where you left it. Each study is a notebook now, standing on your shelf.'
                  : 'There’s a shelf now, and each study is a notebook standing on it. Yours is ready for its first page.'}
              </Lead>
            </div>
            <div className="paper-step__buttons">
              <Button onClick={() => setStep('ask')}>Continue</Button>
              <Button kind="quiet" onClick={() => window.open(releaseNotesUrl, '_blank', 'noopener,noreferrer')}>
                See what’s new
              </Button>
            </div>
          </div>
        ) : step === 'ask' ? (
          <AskNextTime fromHarvous3 onPassword={() => setStep('password')} onDone={onDone} />
        ) : (
          <PickPassword email={email} onBack={() => setStep('ask')} onDone={onDone} />
        )}
      </PaperStage>
    </div>,
    document.body,
  );
}
