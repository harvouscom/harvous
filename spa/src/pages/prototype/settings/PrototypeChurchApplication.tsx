/**
 * "Bring {church} to Harvous" — a staff member asking for their church, from Settings › My Church.
 *
 * Shown under a church the person picked that is not on Harvous yet. It starts from that pick —
 * the Here's My Church listing carries the church's name, place and service times — so the form
 * asks only what the directory can't know, and asks it in taps: role, what they would start
 * with, when, and about how many on a Sunday. Email is the account's unless they change it.
 * Design: canvas "How a church starts on Harvous", form A (Derek, Dec 17 2026).
 *
 * Concierge, on purpose: submitting asks; a Harvous admin approves, which creates the church's
 * staff organization with this person as its admin and starts a 30-day pilot. Until then nothing
 * changes for anyone, and the sent state says so, step by step.
 */
import { useState, type FormEvent } from 'react';
import { useUser } from '@clerk/clerk-react';
import { APIError } from '../../../lib/api';
import { useChurchApplicationActions, useMyChurchApplication } from '../../../hooks/queries/useChurchApplication';
import { SettingsGroup, SettingsRow } from './SettingsShell';
import { ErrorText } from './account/accountShared';
import Icon from '@/components/react/Icon';
import {
  CHURCH_APPLICATION_MINISTRIES,
  CHURCH_APPLICATION_ROLES,
  CHURCH_APPLICATION_START_WHEN,
  CHURCH_APPLICATION_SUNDAY_SIZES,
} from '@/utils/church-application-options';
import '../../../styles/church-application.css';

const OTHER_ROLE = 'Something else';

function browserTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function Chips({
  options,
  isOn,
  onToggle,
  disabled,
}: {
  options: readonly string[];
  isOn: (option: string) => boolean;
  onToggle: (option: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="pds-capp__chips">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className="pds-capp__chip"
          aria-pressed={isOn(option)}
          disabled={disabled}
          onClick={() => onToggle(option)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

/** After sending: what they asked, then what happens, in order. */
function SentState({
  churchName,
  summary,
  email,
  startWith,
  onWithdraw,
  withdrawing,
}: {
  churchName: string;
  summary: string;
  email: string | null;
  startWith: string | null;
  onWithdraw: () => void;
  withdrawing: boolean;
}) {
  const channels = startWith ? `A channel each for ${startWith}` : 'Channels for each ministry';
  return (
    <div className="pds-capp">
      <span className="pds-capp__badge">Request sent</span>
      <div className="pds-capp__head">
        <h2 className="pds-capp__title">What happens next</h2>
        <p className="pds-capp__lede">{`We set every church up personally. Nothing changes for anyone at ${churchName} until then.`}</p>
      </div>
      <ol className="pds-capp__panel pds-capp__steps">
        <li className="pds-capp__step">
          <span className="pds-capp__num pds-capp__num--done" aria-hidden>
            <Icon name="check" size={11} />
          </span>
          <span>
            <span className="pds-capp__step-title">You asked</span>
            <span className="pds-capp__step-meta">{summary}</span>
          </span>
        </li>
        <li className="pds-capp__step">
          <span className="pds-capp__num" aria-hidden>2</span>
          <span>
            <span className="pds-capp__step-title">We write to you</span>
            <span className="pds-capp__step-meta">
              {email ? `At ${email}, to find a time to set it up together` : 'To find a time to set it up together'}
            </span>
          </span>
        </li>
        <li className="pds-capp__step">
          <span className="pds-capp__num" aria-hidden>3</span>
          <span>
            <span className="pds-capp__step-title">Your church goes on Harvous</span>
            <span className="pds-capp__step-meta">{`You become its admin. ${channels}, your service times, and a join link.`}</span>
          </span>
        </li>
        <li className="pds-capp__step">
          <span className="pds-capp__num" aria-hidden>4</span>
          <span>
            <span className="pds-capp__step-title">A 30-day pilot</span>
            <span className="pds-capp__step-meta">Invite your team, publish a study plan, and see who follows along.</span>
          </span>
        </li>
      </ol>
      <button type="button" className="pds-capp__quiet" disabled={withdrawing} onClick={onWithdraw}>
        Withdraw request
      </button>
    </div>
  );
}

export default function PrototypeChurchApplication({
  church,
  startOpen = false,
}: {
  /** The church the person picked. `hmcChurchId` null = typed by hand (not in the directory). */
  church: { hmcChurchId: string | null; name: string; city: string | null; state: string | null; country: string | null };
  /** Arrived from "Bring your church to Harvous" (/churches/start): open the form straight away. */
  startOpen?: boolean;
}) {
  const { user } = useUser();
  const { data } = useMyChurchApplication();
  const { submit, withdraw } = useChurchApplicationActions();
  const accountEmail = user?.primaryEmailAddress?.emailAddress ?? '';
  const [open, setOpen] = useState(startOpen);
  const [role, setRole] = useState('');
  const [otherRole, setOtherRole] = useState('');
  const [ministries, setMinistries] = useState<string[]>([]);
  const [startWhen, setStartWhen] = useState('');
  const [sundaySize, setSundaySize] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const application = data?.application ?? null;
  const sameChurch =
    application && (application.hmcChurchId ? application.hmcChurchId === church.hmcChurchId : application.name === church.name);

  if (application?.status === 'pending' && sameChurch) {
    const summary = [
      application.applicantRole,
      application.startWith,
      application.startWhen,
      application.sundaySize ? `${application.sundaySize} on a Sunday` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <SentState
        churchName={application.name}
        summary={summary}
        email={application.contactEmail ?? (accountEmail || null)}
        startWith={application.startWith ?? null}
        withdrawing={withdraw.isPending}
        onWithdraw={() => withdraw.mutate(application.id)}
      />
    );
  }

  if (application?.status === 'approved' && data?.church) {
    return (
      <p className="proto-caption" style={{ margin: '4px 0 12px', color: 'var(--pds-text-secondary)' }}>
        {`${data.church.name} is on Harvous, and you’re its admin. Open My Church from the sidebar to set it up.`}
      </p>
    );
  }

  const roleValue = role === OTHER_ROLE ? otherRole.trim() : role;
  const busy = submit.isPending;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!roleValue) {
      setError('Pick your role at the church.');
      return;
    }
    const contactEmail = email.trim() || accountEmail || null;
    try {
      await submit.mutateAsync({
        hmcChurchId: church.hmcChurchId,
        name: church.hmcChurchId ? null : church.name,
        city: church.city,
        state: church.state,
        country: church.country,
        applicantRole: roleValue,
        contactEmail,
        timezone: browserTimezone(),
        notes: notes.trim() || null,
        startWith: ministries.length ? ministries : null,
        startWhen: startWhen || null,
        sundaySize: sundaySize || null,
      });
      setOpen(false);
    } catch (e) {
      setError(e instanceof APIError ? e.message : 'Could not send your request. Try again.');
    }
  };

  if (!open) {
    return (
      <>
        {application?.status === 'declined' && sameChurch ? (
          <p className="proto-caption" style={{ margin: '4px 0 8px', color: 'var(--pds-text-secondary)' }}>
            {application.decisionNote
              ? `Your last request wasn’t approved: ${application.decisionNote}`
              : 'Your last request wasn’t approved. You can ask again.'}
          </p>
        ) : null}
        <SettingsGroup>
          <SettingsRow
            label={`Bring ${church.name} to Harvous`}
            sublabel="For pastors and staff · channels, study plans and Review for your congregation"
            leadingIcon="church"
            onClick={() => setOpen(true)}
          />
        </SettingsGroup>
      </>
    );
  }

  return (
    <form className="pds-capp" onSubmit={onSubmit}>
      <div className="pds-capp__head">
        <h2 className="pds-capp__title">{`Bring ${church.name} to Harvous`}</h2>
        <p className="pds-capp__lede">A few taps. We set churches up with you personally, then you invite your team.</p>
      </div>

      <fieldset className="pds-capp__q">
        <legend>Your role</legend>
        <Chips
          options={[...CHURCH_APPLICATION_ROLES, OTHER_ROLE]}
          isOn={(option) => role === option}
          onToggle={(option) => setRole((current) => (current === option ? '' : option))}
          disabled={busy}
        />
        {role === OTHER_ROLE ? (
          <label className="proto-settings-field" style={{ margin: '10px 0 0' }}>
            <span className="proto-settings-field__label">What do you do there?</span>
            <input
              className="proto-settings-field__input proto-create-folder-sheet__name-input"
              type="text"
              value={otherRole}
              placeholder="Elder, worship leader…"
              disabled={busy}
              maxLength={80}
              onChange={(e) => setOtherRole(e.target.value)}
              autoFocus
            />
          </label>
        ) : null}
      </fieldset>

      <fieldset className="pds-capp__q">
        <legend>What would you start with? Pick any</legend>
        <Chips
          options={CHURCH_APPLICATION_MINISTRIES}
          isOn={(option) => ministries.includes(option)}
          onToggle={(option) =>
            setMinistries((current) =>
              current.includes(option) ? current.filter((m) => m !== option) : [...current, option],
            )
          }
          disabled={busy}
        />
      </fieldset>

      <fieldset className="pds-capp__q">
        <legend>When would you like to start?</legend>
        <div className="pds-capp__seg">
          {CHURCH_APPLICATION_START_WHEN.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={startWhen === option}
              disabled={busy}
              onClick={() => setStartWhen((current) => (current === option ? '' : option))}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="pds-capp__q">
        <legend>About how many on a Sunday?</legend>
        <Chips
          options={CHURCH_APPLICATION_SUNDAY_SIZES}
          isOn={(option) => sundaySize === option}
          onToggle={(option) => setSundaySize((current) => (current === option ? '' : option))}
          disabled={busy}
        />
      </fieldset>

      <div className="pds-capp__panel">
        <div className="pds-capp__row">
          {editingEmail || !accountEmail ? (
            <label className="proto-settings-field">
              <span className="proto-settings-field__label">Best email to reach you</span>
              <input
                className="proto-settings-field__input proto-create-folder-sheet__name-input"
                type="email"
                value={email}
                placeholder={accountEmail}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                autoFocus={editingEmail}
              />
            </label>
          ) : (
            <>
              <span className="pds-capp__row-text">
                <span className="pds-capp__row-label">We’ll write to</span>
                <span className="pds-capp__row-value">{accountEmail}</span>
              </span>
              <button type="button" className="pds-capp__link" disabled={busy} onClick={() => setEditingEmail(true)}>
                Change
              </button>
            </>
          )}
        </div>
        <div className="pds-capp__row">
          {noteOpen ? (
            <label className="proto-settings-field">
              <span className="proto-settings-field__label">Anything we should know (optional)</span>
              <textarea
                className="proto-settings-field__input proto-create-folder-sheet__name-input"
                value={notes}
                rows={3}
                maxLength={1000}
                disabled={busy}
                onChange={(e) => setNotes(e.target.value)}
                autoFocus
              />
            </label>
          ) : (
            <>
              <span className="pds-capp__row-text">
                <span className="pds-capp__row-value" style={{ color: 'var(--pds-text-secondary)' }}>Add a note (optional)</span>
              </span>
              <button type="button" className="pds-capp__link" disabled={busy} onClick={() => setNoteOpen(true)}>
                Add
              </button>
            </>
          )}
        </div>
      </div>

      {error ? <ErrorText>{error}</ErrorText> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <button type="submit" className="proto-settings-btn" disabled={busy || !roleValue}>
          {busy ? 'Sending…' : 'Send request'}
        </button>
        <button type="button" className="pds-capp__quiet" style={{ alignSelf: 'center' }} disabled={busy} onClick={() => setOpen(false)}>
          Not now
        </button>
      </div>
    </form>
  );
}
