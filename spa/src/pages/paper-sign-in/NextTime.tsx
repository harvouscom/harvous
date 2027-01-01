/**
 * "How do you want to sign in?" asked once: of someone new after their cover, and of someone coming
 * from Harvous 3 after the 4. Every answer, and no answer, leaves them signed in.
 */
import { useState, type ReactNode } from 'react';
import { canUsePasskeys, savePasskey, savePassword } from '../../lib/own-sign-in/requests';
import { Button, EmailIcon, Field, Heading, Lead, PasskeyIcon, PasswordIcon, Trouble, problemWords } from './parts';

export const MIN_PASSWORD_LENGTH = 10;

function Choice(props: {
  icon: ReactNode;
  name: string;
  about: string;
  first?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`paper-choice${props.first ? ' paper-choice--first' : ''}`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className="paper-choice__icon">{props.icon}</span>
      <span className="paper-choice__words">
        <span className="paper-choice__name">{props.name}</span>
        <span className="paper-choice__about">{props.about}</span>
      </span>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

export function AskNextTime({
  fromHarvous3,
  onPassword,
  onDone,
}: {
  fromHarvous3: boolean;
  onPassword: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const withPasskey = canUsePasskeys();

  async function addPasskey() {
    setBusy(true);
    setTrouble('');
    try {
      await savePasskey();
      onDone();
    } catch (error) {
      setTrouble(problemWords(error));
      setBusy(false);
    }
  }

  return (
    <div className="paper-step">
      <div className="paper-step__top paper-step__top--small">
        <Heading>
          {fromHarvous3 ? 'How do you want to sign in from now on?' : 'How do you want to sign in next time?'}
        </Heading>
        <Lead>You stay signed in for a year{fromHarvous3 ? ' now' : ''}, so this hardly ever comes up.</Lead>
      </div>
      <div className="paper-choices">
        {withPasskey ? (
          <Choice
            first
            icon={<PasskeyIcon />}
            name="Passkey"
            about="Your face or fingerprint"
            disabled={busy}
            onClick={addPasskey}
          />
        ) : null}
        <Choice
          icon={<PasswordIcon />}
          name="Password"
          about={fromHarvous3 ? 'Pick a new one' : 'Pick one now'}
          disabled={busy}
          onClick={onPassword}
        />
        <Choice
          icon={<EmailIcon />}
          name="Email code"
          about={fromHarvous3 ? 'Keep it the way it is now' : 'Get a new one each time'}
          disabled={busy}
          onClick={onDone}
        />
      </div>
      <Trouble>{trouble}</Trouble>
      <p className="paper-small">You can change this any time in Settings.</p>
    </div>
  );
}

export function PickPassword({ email, onBack, onDone }: { email: string; onBack: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');

  async function save() {
    if (password.length < MIN_PASSWORD_LENGTH) {
      setTrouble(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    setTrouble('');
    try {
      await savePassword(password);
      onDone();
    } catch (error) {
      setTrouble(problemWords(error));
      setBusy(false);
    }
  }

  return (
    <form
      className="paper-step"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="paper-step__top">
        <Heading>Pick a password</Heading>
        <Lead>At least {MIN_PASSWORD_LENGTH} characters. A short sentence works well.</Lead>
      </div>
      {/* So a password manager files it under the right name. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field
        label="New password"
        secret
        name="new-password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Trouble>{trouble}</Trouble>
      <div className="paper-step__buttons">
        <Button busy={busy}>Save password</Button>
        <Button kind="text" onClick={onBack} disabled={busy}>
          Go back
        </Button>
      </div>
    </form>
  );
}
