import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { SignInProblem, type Problem } from '../../lib/own-sign-in/requests';

/** What went wrong, in words that say what to do next. Empty when there is nothing to say. */
const WORDS: Record<Problem, string> = {
  'wrong-code': 'That code doesn’t match. Check the newest email.',
  'old-code': 'That code has run out. Send another one.',
  'no-account': 'There are no notes under that email.',
  'wrong-password': 'That password doesn’t match this email. A code will get you in.',
  'too-many': 'Too many tries. Wait a few minutes and try again.',
  'not-sent': 'We couldn’t send your code. Try again in a moment.',
  'bad-email': 'Check that email and try again.',
  'sign-in-again': 'It’s been a while since you signed in. You can add this in Settings.',
  taken: 'That email already belongs to another Harvous account.',
  cancelled: '',
  offline: 'You seem to be offline. Try again when you’re connected.',
  other: 'Something went wrong. Please try again.',
};
export const problemWords = (error: unknown): string => WORDS[error instanceof SignInProblem ? error.kind : 'other'];
export const isProblem = (error: unknown, ...kinds: Problem[]): boolean =>
  error instanceof SignInProblem && kinds.includes(error.kind);

export const Heading = ({ children }: { children: ReactNode }) => (
  <h1 className="paper-heading" tabIndex={-1} data-proto-dialog-heading>
    {children}
  </h1>
);
export const Marked = ({ children }: { children: ReactNode }) => (
  <span className="paper-heading__mark">{children}</span>
);
export const Lead = ({ children }: { children: ReactNode }) => <p className="paper-lead">{children}</p>;
export const Trouble = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="paper-trouble" role="alert">
      {children}
    </p>
  ) : null;

type ButtonProps = {
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  kind?: 'main' | 'quiet' | 'text' | 'soft';
  children: ReactNode;
};
/** With no `onClick` it sends the form it is in. */
export const Button = ({ onClick, busy, disabled, kind = 'main', children }: ButtonProps) => (
  <button
    type={onClick ? 'button' : 'submit'}
    className={`paper-btn paper-btn--${kind}`}
    onClick={onClick}
    disabled={disabled || busy}
    aria-busy={busy || undefined}
  >
    {children}
  </button>
);

export function Field({
  label,
  secret,
  ...input
}: { label: string; secret?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="paper-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} type={secret ? (shown ? 'text' : 'password') : input.type} />
      {secret ? (
        <button type="button" className="paper-field__show" onClick={() => setShown(!shown)} aria-pressed={shown}>
          {shown ? 'Hide' : 'Show'}
        </button>
      ) : null}
    </div>
  );
}

/** One real box, so typing, pasting and a phone's suggested code all work, drawn as six. */
export function CodeBoxes({
  value,
  wrong,
  onChange,
}: {
  value: string;
  wrong: boolean;
  onChange: (code: string) => void;
}) {
  return (
    <div className={`paper-code${wrong ? ' paper-code--wrong' : ''}`}>
      <input
        aria-label="6-digit code"
        aria-invalid={wrong || undefined}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden className={i === Math.min(value.length, 5) ? 'is-next' : undefined}>
          {value[i] ?? ''}
        </span>
      ))}
    </div>
  );
}

const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;
export const PasskeyIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...line}>
    <circle cx="9" cy="7.5" r="3.6" />
    <path d="M3 19.5c0-3.6 2.6-6 6-6 1 0 2 .2 2.8.6" />
    <circle cx="17.3" cy="11.8" r="2.7" />
    <path d="M17.3 14.5v6.3M17.3 18h2.2" />
  </svg>
);
export const PasswordIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...line}>
    <rect x="3" y="7" width="18" height="10" rx="4" />
    <path d="M8 12h.01M12 12h.01M16 12h.01" />
  </svg>
);
export const EmailIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden {...line}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M4 8l8 5.500L20 8" />
  </svg>
);
