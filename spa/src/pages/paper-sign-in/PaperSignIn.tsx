/**
 * Signing in, and making an account: one way in for both. You type your email, and what we find
 * decides the next sheet. Shown by SignInPage and SignUpPage when Harvous's own sign-in is on.
 *
 * The rest of the app is told someone is signed in only when the last sheet is done (`finish`).
 * Until then the page that holds this one would send them to Home in the middle of picking a cover.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LEGAL } from '@/utils/legal-versions';
import { NOTEBOOK_COVERS, type NotebookCover as Cover } from '@/utils/onboarding-state';
import { postLegalAcknowledgment } from '../../hooks/queries/useLegalStatus';
import { seedProfileNamesAfterSignUp } from '../../hooks/queries/useProfile';
import { useAuthFormKeyboardScroll } from '../../hooks/useAuthFormKeyboardScroll';
import { hasGuestSession } from '../../lib/guest-session';
import { askedHere, openedWith, rememberAsked } from '../../lib/own-sign-in/email-link';
import {
  canUsePasskeys,
  saveName,
  sendCode,
  signInWithCode,
  signInWithPasskey,
  signInWithPassword,
  startFresh,
} from '../../lib/own-sign-in/requests';
import { refreshSession } from '../../lib/own-sign-in/session';
import { updateOnboardingState } from '../../lib/proto-onboarding-sync';
import { clearAuthDraft, readAuthDraft, writeAuthDraft } from '../../utils/auth-form-draft';
import { clearSignupAttributionCookie, resolveSignupAttribution } from '../../utils/signup-attribution';
import { AskNextTime, PickPassword } from './NextTime';
import NotebookCover from './NotebookCover';
import PaperStage from './PaperStage';
import {
  Button,
  CodeBoxes,
  Field,
  Heading,
  Lead,
  Marked,
  PasskeyIcon,
  Trouble,
  isProblem,
  problemWords,
} from './parts';
import { SAMPLE_PAGES, pagesFromTrying } from './pages';

type Step = 'email' | 'code' | 'password' | 'first-time' | 'cover' | 'next-time' | 'set-password';

const looksLikeEmail = (email: string) => /^\S+@\S+\.\S{2,}$/.test(email.trim());

/**
 * Where the page opens: on the code sheet when they came from the email, or went to read it.
 * The link is kept until a step is taken, because React may build this page twice before anyone
 * sees it, and the code would go with the first.
 */
function opening() {
  const { link } = openedWith;
  if (link) return { step: 'code' as Step, email: link.email, code: link.code, useNow: askedHere(link.email) };
  const draft = readAuthDraft('signIn');
  const waiting = draft?.step === 'enterCode' && askedHere(draft.email);
  return { step: (waiting ? 'code' : 'email') as Step, email: draft?.email ?? '', code: '', useNow: false };
}

export default function PaperSignIn() {
  const queryClient = useQueryClient();
  const [start] = useState(opening);
  const [step, setStep] = useState<Step>(start.step);
  const [email, setEmail] = useState(start.email);
  const [code, setCode] = useState(start.code);
  const [wrongCode, setWrongCode] = useState(false);
  const [password, setPassword] = useState('');
  const [cover, setCover] = useState<Cover>('green');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [said, setSaid] = useState('');
  const userId = useRef('');
  const [trying] = useState(() => (hasGuestSession() ? pagesFromTrying() : null));
  useAuthFormKeyboardScroll();

  useEffect(() => {
    if (step === 'email' || step === 'code') {
      writeAuthDraft({ mode: 'signIn', step: step === 'code' ? 'enterCode' : 'enterEmail', email });
    }
  }, [step, email]);

  function go(next: Step) {
    openedWith.link = null;
    setTrouble('');
    setSaid('');
    setWrongCode(false);
    setStep(next);
  }

  /** One thing at a time, with anything that goes wrong said on the sheet. */
  async function run(action: () => Promise<void>, onProblem?: (error: unknown) => boolean) {
    if (busy) return;
    setBusy(true);
    setTrouble('');
    setSaid('');
    try {
      await action();
    } catch (error) {
      if (!onProblem?.(error)) setTrouble(problemWords(error));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    openedWith.link = null;
    clearAuthDraft();
    // The page around this one sees the answer and takes them where they were going.
    await refreshSession();
  }

  const askForCode = () =>
    run(async () => {
      if (!looksLikeEmail(email)) {
        setTrouble('Check that email and try again.');
        return;
      }
      await sendCode(email.trim());
      rememberAsked(email);
      setCode('');
      const again = step === 'code';
      go('code');
      if (again) setSaid('We sent another one.');
    });

  const enterCode = (digits: string) =>
    run(
      async () => {
        await signInWithCode(email.trim(), digits);
        await finish();
      },
      (error) => {
        if (isProblem(error, 'no-account')) go('first-time');
        else if (isProblem(error, 'wrong-code')) setWrongCode(true);
        else return false;
        return true;
      },
    );

  const enterPassword = () =>
    run(async () => {
      await signInWithPassword(email.trim(), password);
      await finish();
    });

  const enterPasskey = () =>
    run(async () => {
      await signInWithPasskey();
      await finish();
    });

  const makeAccount = () =>
    run(
      async () => {
        const { user } = await startFresh(email.trim(), code, resolveSignupAttribution());
        userId.current = user.id;
        clearSignupAttributionCookie();
        clearAuthDraft();
        go('cover');
      },
      (error) => {
        if (!isProblem(error, 'old-code', 'wrong-code')) return false;
        go('code');
        setCode('');
        setTrouble(problemWords(error));
        return true;
      },
    );

  const openNotebook = () =>
    run(async () => {
      const names = { firstName: firstName.trim(), lastName: lastName.trim() };
      if (!names.firstName || !names.lastName) {
        setTrouble('Enter your first and last name.');
        return;
      }
      await saveName(names.firstName, names.lastName);
      updateOnboardingState((state) => ({ ...state, firstCover: cover }));
      seedProfileNamesAfterSignUp(userId.current, { ...names, email: email.trim() });
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      // The sheet says that starting is agreeing. Not awaited: if it fails, the app asks them once.
      void postLegalAcknowledgment(['privacy', 'terms'], 'signup').catch(() => {});
      go('next-time');
    });

  // Opened from the button in the email, in the browser that asked for it: nothing left to press.
  const used = useRef(false);
  useEffect(() => {
    if (!start.useNow || used.current) return;
    used.current = true;
    void enterCode(start.code);
  });

  const submit = (action: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void action();
  };
  const address = <strong>{email.trim()}</strong>;
  const passkeys = canUsePasskeys();
  const pages = trying ?? SAMPLE_PAGES;

  if (step === 'email') {
    return (
      <PaperStage
        step={step}
        pages={pages}
        foot={
          trying ? 'Already have an account? It works for that too.' : 'New here? Type your email and we’ll set you up.'
        }
      >
        <form className="paper-step" onSubmit={submit(askForCode)} noValidate>
          <div className="paper-step__top">
            <Heading>
              {trying ? (
                <>
                  Keep <Marked>what you wrote</Marked>
                </>
              ) : (
                <>
                  Open <Marked>your</Marked> study Bible.
                </>
              )}
            </Heading>
            {trying ? <Lead>It’s only on this device until you have an account.</Lead> : null}
          </div>
          <Field
            label="Email"
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Trouble>{trouble}</Trouble>
          <div className="paper-step__buttons">
            <Button busy={busy}>Continue</Button>
            {passkeys && !trying ? (
              <Button kind="text" onClick={enterPasskey} disabled={busy}>
                <PasskeyIcon />
                Use a passkey
              </Button>
            ) : null}
          </div>
        </form>
      </PaperStage>
    );
  }

  if (step === 'code') {
    return (
      <PaperStage
        step={step}
        pages={pages}
        foot={
          wrongCode ? null : (
            <button type="button" className="paper-stage__foot-link" onClick={() => go('email')}>
              Use a different email
            </button>
          )
        }
      >
        <form className="paper-step" onSubmit={submit(() => (wrongCode ? askForCode() : enterCode(code)))}>
          <div className="paper-step__top">
            <Heading>{wrongCode ? 'Try that again' : 'Check your email'}</Heading>
            <Lead>
              {wrongCode ? (
                <>That code doesn’t match the newest email we sent to {address}.</>
              ) : (
                <>We sent a code to {address}. Type it here, or tap the button in the email.</>
              )}
            </Lead>
          </div>
          <CodeBoxes
            value={code}
            wrong={wrongCode}
            onChange={(digits) => {
              setCode(digits);
              setWrongCode(false);
              setTrouble('');
              if (digits.length === 6 && digits !== code) void enterCode(digits);
            }}
          />
          <Trouble>{trouble}</Trouble>
          <p className="paper-said" role="status">
            {said}
          </p>
          <div className="paper-step__buttons">
            <Button busy={busy} disabled={!wrongCode && code.length < 6}>
              {wrongCode ? 'Send another' : 'Sign in'}
            </Button>
            <div className="paper-step__pair">
              <Button kind="text" onClick={() => go('password')} disabled={busy}>
                Use a password
              </Button>
              <Button kind="soft" onClick={wrongCode ? () => go('email') : askForCode} disabled={busy}>
                {wrongCode ? 'Change email' : 'Send again'}
              </Button>
            </div>
          </div>
        </form>
      </PaperStage>
    );
  }

  if (step === 'password') {
    return (
      <PaperStage step={step} pages={pages} foot="Forgot it? A code gets you in, and you can set a new one.">
        <form className="paper-step" onSubmit={submit(enterPassword)}>
          <Heading>Welcome back</Heading>
          <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
          <Field
            label="Password"
            secret
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Trouble>{trouble}</Trouble>
          <div className="paper-step__buttons">
            <Button busy={busy} disabled={!password}>
              Sign in
            </Button>
            <Button kind="text" onClick={askForCode} disabled={busy}>
              Email me a code
            </Button>
          </div>
        </form>
      </PaperStage>
    );
  }

  if (step === 'first-time') {
    return (
      <PaperStage step={step} pages={pages}>
        <div className="paper-step paper-step--roomy">
          <div className="paper-step__top">
            <Heading>First time here?</Heading>
            <Lead>
              {trying ? (
                <>
                  We don’t know {address} yet. If you already have an account, it’s under another email. What you wrote
                  comes along either way.
                </>
              ) : (
                <>There are no notes under {address}. If you’ve used Harvous before, it was with another email.</>
              )}
            </Lead>
          </div>
          <Trouble>{trouble}</Trouble>
          <div className="paper-step__buttons">
            <Button onClick={makeAccount} busy={busy}>
              Start fresh
            </Button>
            <Button kind="quiet" onClick={() => go('email')} disabled={busy}>
              Try another email
            </Button>
          </div>
        </div>
      </PaperStage>
    );
  }

  if (step === 'cover') {
    return (
      <PaperStage
        step={step}
        pages={pages}
        cover={<NotebookCover color={cover} />}
        foot={
          <>
            By starting, you agree to the{' '}
            <a href={LEGAL.terms.url} target="_blank" rel="noreferrer">
              Terms
            </a>{' '}
            and{' '}
            <a href={LEGAL.privacy.url} target="_blank" rel="noreferrer">
              Privacy Policy
            </a>
            . You must be 13 or older.
          </>
        }
      >
        <form className="paper-step paper-step--close" onSubmit={submit(openNotebook)}>
          <Heading>Pick your cover</Heading>
          <div className="paper-swatches" role="radiogroup" aria-label="Cover color">
            {NOTEBOOK_COVERS.map((color) => (
              <label key={color} className={`paper-swatch paper-book--${color}`}>
                <input
                  type="radio"
                  name="cover"
                  value={color}
                  aria-label={color}
                  checked={cover === color}
                  onChange={() => setCover(color)}
                />
              </label>
            ))}
          </div>
          <Field
            label="First name"
            name="given-name"
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
          />
          <Field
            label="Last name"
            name="family-name"
            autoComplete="family-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
          />
          <Trouble>{trouble}</Trouble>
          <Button busy={busy}>Start</Button>
        </form>
      </PaperStage>
    );
  }

  const done = () => void run(finish);
  return (
    <PaperStage step={step} pages={pages} tall={step === 'next-time'}>
      {step === 'next-time' ? (
        <AskNextTime fromHarvous3={false} onPassword={() => go('set-password')} onDone={done} />
      ) : (
        <PickPassword email={email.trim()} onBack={() => go('next-time')} onDone={done} />
      )}
    </PaperStage>
  );
}
