/**
 * `/connect` — an app such as Claude asks to read someone's Harvous, and they say yes or no.
 *
 * Someone signed out signs in first and comes back. Nothing happens until a button is pressed.
 */
import { useAuth, useUser } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { answer, appName, readAsking, type Asking } from '../../lib/own-sign-in/connect-app';
import { clearPendingAuthRedirect, writePendingAuthRedirect } from '../../lib/pending-auth-redirect';
import { AiAppMark } from '../prototype/settings/ai-app-marks';
import PaperStage from './PaperStage';
import { Button, Heading, Lead, Marked, Trouble, line, problemWords } from './parts';
import { SAMPLE_PAGES } from './pages';

const CanIcon = ({ children }: { children: ReactNode }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...line}>
    {children}
  </svg>
);

/** The app's real icon when we know which app it is, or its mark if that won't load; otherwise a plain tile, whatever it calls itself. */
function AppIcon({ app }: { app: Asking['known'] }) {
  const [missing, setMissing] = useState(!app);
  const mark = app && app.slug !== 'app' && app.slug !== 'cursor' ? app.slug : null;
  return (
    <span className={`paper-app${missing ? ' paper-app--plain' : ''}`} aria-hidden>
      {missing && mark ? (
        <AiAppMark app={mark} size={32} />
      ) : missing ? (
        <svg width="30" height="30" viewBox="0 0 24 24" {...line}>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
          <path d="M16.75 13.5v6.5M13.5 16.75H20" />
        </svg>
      ) : (
        <img src={app?.icon} alt="" width={60} height={60} onError={() => setMissing(true)} />
      )}
    </span>
  );
}

const CAN: readonly [string, ReactNode][] = [
  [
    'Reads your notes and highlights',
    <path key="i" d="M12 6.5C10 5 7 4.5 3.5 4.5v13.5c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4.5C17 4.5 14 5 12 6.5Zm0 0V20" />,
  ],
  ['Starts a new note when you ask', <path key="i" d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19 4 20Zm9.5-13 3.5 3.5" />],
  [
    'Sees your name and email',
    <g key="i">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c.5-4 3.5-6 7.5-6s7 2 7.5 6" />
    </g>,
  ],
];
const CANNOT: readonly [string, ReactNode][] = [
  [
    'Can’t change or delete anything',
    <g key="i">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6 6l12 12" />
    </g>,
  ],
  [
    'Can’t read locked notes',
    <g key="i">
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </g>,
  ],
];

export default function ConnectApp() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const [asking] = useState(() => readAsking(window.location.search));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [trouble, setTrouble] = useState('');

  useEffect(() => {
    if (!isLoaded || !asking) return;
    if (!isSignedIn) {
      const here = window.location.href;
      writePendingAuthRedirect(here);
      void navigate({ to: `/sign-in?redirect_url=${encodeURIComponent(here)}` as never, replace: true });
      return;
    }
    clearPendingAuthRedirect();
    let gone = false;
    appName(asking).then(
      (found) => gone || setName(found),
      (error) => gone || setTrouble(problemWords(error)),
    );
    return () => void (gone = true);
  }, [asking, isLoaded, isSignedIn, navigate]);

  async function reply(accept: boolean) {
    if (!asking || busy) return;
    setBusy(true);
    setTrouble('');
    try {
      window.location.assign(await answer(asking, accept));
      // An app on this device opens beside this page, which stays.
      if (!asking.site) setDone(true);
    } catch (error) {
      setTrouble(problemWords(error));
      setBusy(false);
    }
  }

  if (!asking || (trouble && !name)) {
    return (
      <PaperStage step="stopped" pages={SAMPLE_PAGES}>
        <div className="paper-step paper-step--roomy">
          <div className="paper-step__top">
            <Heading>Nothing to connect</Heading>
            <Lead>{trouble || 'Start from the app you want to connect, and it will bring you back here.'}</Lead>
          </div>
          <Button onClick={() => void navigate({ to: '/' })}>Open Harvous</Button>
        </div>
      </PaperStage>
    );
  }

  if (!name) return <PaperStage step="waiting" pages={SAMPLE_PAGES}>{null}</PaperStage>;

  if (done) {
    return (
      <PaperStage step="done" pages={SAMPLE_PAGES}>
        <div className="paper-step paper-step--roomy">
          <div className="paper-step__top">
            <Heading>Back to {name}</Heading>
            <Lead>You can close this page.</Lead>
          </div>
        </div>
      </PaperStage>
    );
  }

  const email = user?.primaryEmailAddress?.emailAddress;
  return (
    <PaperStage
      step="ask"
      pages={SAMPLE_PAGES}
      foot={
        <>
          {email ? `Signed in as ${email}. ` : ''}You can disconnect it any time in Settings, under Connector.
        </>
      }
    >
      <div className="paper-step">
        <div className="paper-step__top">
          <AppIcon app={asking.known} />
          <Heading>
            Connect <Marked>{name}</Marked>?
          </Heading>
        </div>
        <ul className="paper-can" aria-label={`What ${name} can do`}>
          {CAN.map(([words, icon]) => (
            <li key={words}>
              <CanIcon>{icon}</CanIcon>
              {words}
            </li>
          ))}
        </ul>
        <ul className="paper-can paper-can--not" aria-label={`What ${name} can’t do`}>
          {CANNOT.map(([words, icon]) => (
            <li key={words}>
              <CanIcon>{icon}</CanIcon>
              {words}
            </li>
          ))}
        </ul>
        <Trouble>{trouble}</Trouble>
        <div className="paper-step__buttons">
          <Button onClick={() => void reply(true)} busy={busy}>
            Connect
          </Button>
          <Button kind="text" onClick={() => void reply(false)} disabled={busy}>
            Not now
          </Button>
        </div>
        <p className="paper-small paper-lead">
          {asking.site ? (
            <>
              Next you’ll go back to <strong>{asking.site}</strong>.
            </>
          ) : (
            'Only connect an app you just opened on this device.'
          )}
        </p>
      </div>
    </PaperStage>
  );
}
