/**
 * Settings › Account, when Harvous's own sign-in is on: emails, passkeys, password and devices.
 * Canvas "How should signing in to Harvous work?", page 3. The Clerk versions are in ../account.
 *
 * The server asks for a recent sign-in before anything that changes how someone gets in. That is
 * handled once, here: the screen gives way to "Confirm it's you", and what they were doing is
 * finished for them afterwards.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  SignInProblem,
  addEmail,
  canUsePasskeys,
  confirmWithCode,
  deviceName,
  makeMainEmail,
  readAccount,
  removeEmail,
  removePasskey,
  removePassword,
  renamePasskey,
  savePasskey,
  savePassword,
  sendConfirmCode,
  sendNewEmailCode,
  signOutDevice,
  type OwnAccount,
} from '../../../../lib/own-sign-in/requests';
import { refreshSession } from '../../../../lib/own-sign-in/session';
import { MIN_PASSWORD_LENGTH } from '../../../paper-sign-in/NextTime';
import { whenWritten } from '../../../paper-sign-in/pages';
import { problemWords } from '../../../paper-sign-in/parts';
import { ErrorText, Field } from '../account/accountShared';
import { SettingsConfirmRow, SettingsGroup, SettingsSubScreen } from '../SettingsShell';
import '../../../../styles/own-account.css';

export type OwnAccountView = 'emails' | 'passkeys' | 'password' | 'security';

const KEY = ['own-account'];

/** Runs one change at a time. Resolves true when it happened. */
type Change = (action: () => Promise<unknown>, said?: string) => Promise<boolean>;

interface ScreenProps {
  account: OwnAccount;
  change: Change;
  busy: boolean;
  /** What went wrong, or what was just done. */
  message: ReactNode;
  /** Clears it, for moving between parts of a screen. */
  hush: () => void;
  onBack: () => void;
}

export default function OwnAccountScreen({ view, onBack }: { view: OwnAccountView; onBack: () => void }) {
  const queryClient = useQueryClient();
  const account = useQuery({ queryKey: KEY, queryFn: readAccount, staleTime: 0, retry: 1 });
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [said, setSaid] = useState('');
  const [confirming, setConfirming] = useState(false);
  const waiting = useRef<{ action: () => Promise<unknown>; said: string; settle: (done: boolean) => void } | null>(
    null,
  );

  const hush = () => {
    setTrouble('');
    setSaid('');
  };

  async function attempt(action: () => Promise<unknown>, words: string, mayAsk: boolean): Promise<boolean> {
    hush();
    setBusy(true);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: KEY });
      // The main address is on the profile too.
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      setSaid(words);
      return true;
    } catch (error) {
      if (mayAsk && error instanceof SignInProblem && error.kind === 'sign-in-again') {
        setConfirming(true);
        return await new Promise<boolean>((settle) => {
          waiting.current = { action, said: words, settle };
        });
      }
      setTrouble(problemWords(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const change: Change = (action, words = '') => attempt(action, words, true);

  /** Done confirming, either way: finish what they started, or leave it as it was. */
  async function afterConfirming(proved: boolean) {
    const held = waiting.current;
    waiting.current = null;
    setConfirming(false);
    if (held) held.settle(proved ? await attempt(held.action, held.said, false) : false);
  }

  if (!account.data) {
    return (
      <SettingsSubScreen title={TITLES[view]} onBack={onBack}>
        {account.isError ? (
          <>
            <ErrorText>{problemWords(account.error)}</ErrorText>
            <button
              type="button"
              className="proto-settings-btn proto-settings-btn--secondary"
              onClick={() => void account.refetch()}
            >
              Try again
            </button>
          </>
        ) : null}
      </SettingsSubScreen>
    );
  }

  const message = (
    <div role="status">
      <ErrorText>{trouble}</ErrorText>
      {said ? <p className="own-account__said">{said}</p> : null}
    </div>
  );
  const props: ScreenProps = { account: account.data, change, busy, message, hush, onBack };
  const Screen = SCREENS[view];
  return (
    <>
      {/* Kept while confirming, so nothing they typed is lost. */}
      <div hidden={confirming}>
        <Screen {...props} />
      </div>
      {confirming ? (
        <ConfirmItsYou email={account.data.email} onDone={(proved) => void afterConfirming(proved)} />
      ) : null}
    </>
  );
}

const TITLES: Record<OwnAccountView, string> = {
  emails: 'Email addresses',
  passkeys: 'Passkeys',
  password: 'Password',
  security: 'Devices',
};

const submit = (action: () => unknown) => (e: FormEvent) => {
  e.preventDefault();
  void action();
};

function MainButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="submit" className="proto-settings-btn" disabled={busy || disabled}>
      {busy ? 'One moment…' : children}
    </button>
  );
}

function CodeField({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return (
    <Field
      label="Code"
      value={value}
      placeholder="123456"
      autoComplete="one-time-code"
      inputMode="numeric"
      onChange={(typed) => onChange(typed.replace(/\D/g, '').slice(0, 6))}
    />
  );
}

function ConfirmItsYou({ email, onDone }: { email: string; onDone: (proved: boolean) => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');

  async function run(action: () => Promise<unknown>, next: () => void) {
    setBusy(true);
    setTrouble('');
    try {
      await action();
      next();
    } catch (error) {
      setTrouble(problemWords(error));
    } finally {
      setBusy(false);
    }
  }
  const send = () =>
    run(sendConfirmCode, () => {
      setSent(true);
      setCode('');
    });

  return (
    <SettingsSubScreen title="Confirm it’s you" backLabel="Cancel" onBack={() => onDone(false)}>
      <form
        onSubmit={submit(
          sent
            ? () =>
                run(
                  () => confirmWithCode(code),
                  () => onDone(true),
                )
            : send,
        )}
      >
        <p className="own-account__about">
          {sent ? (
            <>
              We sent a code to <strong>{email}</strong>.
            </>
          ) : (
            <>
              You signed in a while ago. We’ll send a code to <strong>{email}</strong> before changing this.
            </>
          )}
        </p>
        {sent ? <CodeField value={code} onChange={setCode} /> : null}
        <ErrorText>{trouble}</ErrorText>
        <MainButton busy={busy} disabled={sent && code.length < 6}>
          {sent ? 'Confirm' : 'Send code'}
        </MainButton>
        {sent ? (
          <button
            type="button"
            className="own-account__link own-account__link--center"
            disabled={busy}
            onClick={() => void send()}
          >
            Send another
          </button>
        ) : null}
      </form>
    </SettingsSubScreen>
  );
}

/** One thing on the account, with what can be done to it. `asking` swaps those for a question. */
function Item(props: { name: ReactNode; about?: string; tag?: string; asking?: ReactNode; children?: ReactNode }) {
  return (
    <li className="own-account__item">
      <div className="own-account__row">
        <div className="own-account__words">
          <span className="own-account__name">
            {props.name}
            {props.tag ? <span className="own-account__tag">{props.tag}</span> : null}
          </span>
          {props.about ? <span className="own-account__when">{props.about}</span> : null}
        </div>
        {props.children ? <div className="own-account__actions">{props.children}</div> : null}
      </div>
      {props.asking}
    </li>
  );
}

function LinkButton(props: {
  onClick: () => void;
  disabled: boolean;
  danger?: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`own-account__link${props.danger ? ' own-account__link--danger' : ''}`}
      disabled={props.disabled}
      aria-label={props.label}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function Emails({ account, change, busy, message, hush, onBack }: ScreenProps) {
  const [step, setStep] = useState<'list' | 'email' | 'code'>('list');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const go = (next: typeof step) => {
    hush();
    setStep(next);
  };

  async function send() {
    if (!(await change(() => sendNewEmailCode(email.trim())))) return;
    setCode('');
    setStep('code');
  }
  async function add() {
    if (!(await change(() => addEmail(email.trim(), code), 'Added. You can sign in with it now.'))) return;
    setEmail('');
    setStep('list');
  }

  if (step === 'email') {
    return (
      <SettingsSubScreen title="Add an email" backLabel="Back to email addresses" onBack={() => go('list')}>
        <form onSubmit={submit(send)} noValidate>
          <p className="own-account__about">We’ll send it a code to check it’s yours.</p>
          <Field
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={setEmail}
          />
          {message}
          <MainButton busy={busy} disabled={!email.trim()}>
            Continue
          </MainButton>
        </form>
      </SettingsSubScreen>
    );
  }

  if (step === 'code') {
    return (
      <SettingsSubScreen title="Check your email" backLabel="Back to the email" onBack={() => go('email')}>
        <form onSubmit={submit(add)}>
          <p className="own-account__about">
            We sent a code to <strong>{email.trim()}</strong>.
          </p>
          <CodeField value={code} onChange={setCode} />
          {message}
          <MainButton busy={busy} disabled={code.length < 6}>
            Add email
          </MainButton>
          <button
            type="button"
            className="own-account__link own-account__link--center"
            disabled={busy}
            onClick={() => void send()}
          >
            Send another
          </button>
        </form>
      </SettingsSubScreen>
    );
  }

  return (
    <SettingsSubScreen title={TITLES.emails} onBack={onBack}>
      <p className="own-account__about">Any of these signs you in. Codes and news from Harvous go to the main one.</p>
      <SettingsGroup>
        <ul className="own-account__list">
          <Item name={account.email} tag="Main" />
          {account.otherEmails.map((other) => (
            <Item
              key={other}
              name={other}
              asking={
                removing === other ? (
                  <SettingsConfirmRow
                    prompt="You won’t be able to sign in with it."
                    confirmLabel="Remove"
                    busy={busy}
                    onConfirm={() => void change(() => removeEmail(other), 'Removed.').then(() => setRemoving(null))}
                    onCancel={() => setRemoving(null)}
                  />
                ) : null
              }
            >
              {removing === other ? null : (
                <>
                  <LinkButton
                    label={`Make ${other} the main email`}
                    disabled={busy}
                    onClick={() =>
                      // The rest of the app shows the main address, so it asks again who this is.
                      void change(() => makeMainEmail(other).then(refreshSession), 'That’s your main email now.')
                    }
                  >
                    Make main
                  </LinkButton>
                  <LinkButton danger label={`Remove ${other}`} disabled={busy} onClick={() => setRemoving(other)}>
                    Remove
                  </LinkButton>
                </>
              )}
            </Item>
          ))}
        </ul>
      </SettingsGroup>
      {message}
      <button type="button" className="proto-settings-btn" onClick={() => go('email')}>
        Add an email
      </button>
    </SettingsSubScreen>
  );
}

function Passkeys({ account, change, busy, message, hush, onBack }: ScreenProps) {
  const [open, setOpen] = useState<{ id: string; what: 'rename' | 'remove' } | null>(null);
  const [name, setName] = useState('');
  const close = () => setOpen(null);
  const supported = canUsePasskeys();

  return (
    <SettingsSubScreen title={TITLES.passkeys} onBack={onBack}>
      <p className="own-account__about">
        Sign in with the face, fingerprint or screen lock on each device. Your email code always works too.
      </p>
      {account.passkeys.length > 0 ? (
        <SettingsGroup>
          <ul className="own-account__list">
            {account.passkeys.map((key) => {
              const called = key.name || 'Passkey';
              const asking = open?.id === key.id ? open.what : null;
              return (
                <Item
                  key={key.id}
                  name={called}
                  about={key.createdAt ? `Added ${inSentence(key.createdAt)}` : undefined}
                  asking={
                    asking === 'remove' ? (
                      <SettingsConfirmRow
                        prompt="It will stop signing you in. You can add it again."
                        confirmLabel="Remove"
                        busy={busy}
                        onConfirm={() => void change(() => removePasskey(key.id), 'Removed.').then(close)}
                        onCancel={close}
                      />
                    ) : asking === 'rename' ? (
                      <form
                        className="own-account__rename"
                        onSubmit={submit(async () => {
                          if (await change(() => renamePasskey(key.id, name.trim()))) close();
                        })}
                      >
                        <Field label="Name" value={name} onChange={(typed) => setName(typed.slice(0, 60))} />
                        <MainButton busy={busy} disabled={!name.trim()}>
                          Save
                        </MainButton>
                      </form>
                    ) : null
                  }
                >
                  {asking ? null : (
                    <>
                      <LinkButton
                        label={`Rename ${called}`}
                        disabled={busy}
                        onClick={() => {
                          hush();
                          setName(called);
                          setOpen({ id: key.id, what: 'rename' });
                        }}
                      >
                        Rename
                      </LinkButton>
                      <LinkButton
                        danger
                        label={`Remove ${called}`}
                        disabled={busy}
                        onClick={() => setOpen({ id: key.id, what: 'remove' })}
                      >
                        Remove
                      </LinkButton>
                    </>
                  )}
                </Item>
              );
            })}
          </ul>
        </SettingsGroup>
      ) : null}
      {message}
      {open?.what === 'rename' ? null : supported ? (
        <button
          type="button"
          className="proto-settings-btn"
          disabled={busy}
          onClick={() => void change(savePasskey, 'Passkey added.')}
        >
          {busy ? 'One moment…' : 'Add a passkey'}
        </button>
      ) : (
        <p className="own-account__about">This browser can’t save a passkey. Try another browser or device.</p>
      )}
    </SettingsSubScreen>
  );
}

function Password({ account, change, busy, message, onBack }: ScreenProps) {
  const has = account.hasPassword;
  const [password, setPassword] = useState('');
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [removing, setRemoving] = useState(false);

  return (
    <SettingsSubScreen title={TITLES.password} onBack={onBack}>
      <form
        onSubmit={submit(async () => {
          if (
            await change(
              () => savePassword(password, signOutOthers),
              has ? 'Your new password is saved.' : 'Your password is saved.',
            )
          )
            setPassword('');
        })}
      >
        <p className="own-account__about">
          {has
            ? 'Pick a new one here, even if you forgot the old one.'
            : 'Sign in without waiting for a code. Your email code always works too.'}
        </p>
        {/* So a password manager files it under the right name. */}
        <input type="text" name="username" autoComplete="username" value={account.email} readOnly hidden />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
        />
        <p className="own-account__hint">At least {MIN_PASSWORD_LENGTH} characters. A short sentence works well.</p>
        {has ? (
          <label className="own-account__check">
            <input type="checkbox" checked={signOutOthers} onChange={(e) => setSignOutOthers(e.target.checked)} />
            Sign out my other devices
          </label>
        ) : null}
        {message}
        <MainButton busy={busy} disabled={password.length < MIN_PASSWORD_LENGTH}>
          Save password
        </MainButton>
      </form>
      {has ? (
        removing ? (
          <SettingsConfirmRow
            prompt="You’ll sign in with a code or a passkey."
            confirmLabel="Remove"
            busy={busy}
            onConfirm={() => void change(removePassword, 'Password removed.').then(() => setRemoving(false))}
            onCancel={() => setRemoving(false)}
          />
        ) : (
          <button
            type="button"
            className="own-account__link own-account__link--center own-account__link--danger"
            disabled={busy}
            onClick={() => setRemoving(true)}
          >
            Remove password
          </button>
        )
      ) : null}
    </SettingsSubScreen>
  );
}

/** "Today" in the middle of a sentence is "today". Dates stay as they are. */
const inSentence = (at: string) =>
  whenWritten(at).replace(/^(Just now|Today|Yesterday)$/, (word) => word.toLowerCase());

function Devices({ account, change, busy, message, onBack }: ScreenProps) {
  return (
    <SettingsSubScreen title={TITLES.security} onBack={onBack}>
      <p className="own-account__about">You stay signed in for a year on each one, unless you sign out.</p>
      <SettingsGroup>
        <ul className="own-account__list">
          {[...account.devices]
            .sort((a, b) => Number(b.here) - Number(a.here))
            .map((device) => {
              const name = deviceName(device.userAgent);
              return (
                <Item
                  key={device.id}
                  name={name}
                  about={device.here ? 'This device' : `Last used ${inSentence(device.usedAt)}`}
                >
                  {device.here ? null : (
                    <LinkButton
                      danger
                      label={`Sign out ${name}`}
                      disabled={busy}
                      onClick={() => void change(() => signOutDevice(device.id), 'Signed out.')}
                    >
                      Sign out
                    </LinkButton>
                  )}
                </Item>
              );
            })}
        </ul>
      </SettingsGroup>
      {message}
    </SettingsSubScreen>
  );
}

const SCREENS: Record<OwnAccountView, (props: ScreenProps) => ReactNode> = {
  emails: Emails,
  passkeys: Passkeys,
  password: Password,
  security: Devices,
};
