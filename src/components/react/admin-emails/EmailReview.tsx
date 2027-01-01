/** The last look: the real email, as one person would get it, and who it's from, who gets it and when. */
import { useId, useState, type ReactNode } from 'react';
import { useEmailAudience, useEmailPeople, useEmailSending, type AdminEmail, type EmailPerson } from '@/hooks/queries/useAdminEmails';
import { emailProblems, fillFor, renderEmail, type EmailDraft } from '@/utils/email-blocks';
import { toast } from '@/utils/toast';
import { deliveryProblems, EMAIL_LAST_VISIT, EMAIL_WHO, type EmailDelivery } from '@/utils/email-delivery';

const PRIMARY = 'proto-settings-btn proto-ink-on-accent';
const INPUT = 'proto-settings-field__input';
const SECONDARY = 'proto-settings-btn proto-settings-btn--secondary';
const say = (error: unknown) => toast.error(error instanceof Error ? error.message : 'That didn’t work');
const moment = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const n = (value: number) => value.toLocaleString();

function Field({ name, children }: { name: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="admin-emails__field">
      <label htmlFor={id}>{name}</label>
      {children(id)}
    </div>
  );
}

function Pick({ name, value, options, onPick }: { name: string; value: string; options: ReadonlyArray<readonly [string, string]>; onPick: (value: string) => void }) {
  return (
    <Field name={name}>
      {(id) => (
        <select id={id} className={INPUT} value={value} onChange={(e) => onPick(e.target.value)}>
          {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      )}
    </Field>
  );
}

/** An ISO time as the "2027-01-05T09:00" a date box wants, in this computer's time. */
function localTime(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Tomorrow at nine in the morning, here. */
function tomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

function SeeItAs({ person, onPick }: { person: EmailPerson | null; onPick: (person: EmailPerson | null) => void }) {
  const [find, setFind] = useState('');
  const people = useEmailPeople(find.trim());
  if (person) {
    return (
      <div className="admin-emails__row">
        <p>Shown as <strong>{person.name}</strong></p>
        <button type="button" className="proto-settings-btn proto-settings-btn--secondary" onClick={() => onPick(null)}>Clear</button>
      </div>
    );
  }
  return (
    <Field name="See it as">
      {(id) => (
        <div className="admin-emails__find">
          <input id={id} type="search" className={INPUT} placeholder="Find a person" autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
          {find.trim() && people.data ? (
            <ul className="admin-emails__picks">
              {people.data.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => (onPick(p), setFind(''))}>
                    <strong>{p.name}</strong>
                    <span className="admin-emails__quiet">{p.email}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="admin-emails__quiet">
            {people.isError ? people.error.message : find.trim() && people.data && !people.data.length ? 'Nobody who gets emails matches that.' : 'Shown for somebody we know nothing about.'}
          </p>
        </div>
      )}
    </Field>
  );
}

function Delivery({ delivery: d, onChange }: { delivery: EmailDelivery; onChange: (part: Partial<EmailDelivery>) => void }) {
  const audience = useEmailAudience(d, true);
  const who = audience.data;
  // A tag that was chosen stays in the list even after nobody has it.
  const tags = (chosen: string, none: string) => [['', none], ...[...new Set([...(who?.tags ?? []), ...(chosen ? [chosen] : [])])].map((tag) => [tag, tag])] as Array<[string, string]>;
  return (
    <>
      <Field name="From">{(id) => <input id={id} className={INPUT} value={d.fromName} maxLength={120} onChange={(e) => onChange({ fromName: e.target.value })} />}</Field>
      <Field name="Replies go to">{(id) => <input id={id} type="email" className={INPUT} value={d.replyTo} maxLength={120} onChange={(e) => onChange({ replyTo: e.target.value })} />}</Field>
      <Pick name="Who gets it" value={d.who} options={EMAIL_WHO} onPick={(value) => onChange({ who: value as EmailDelivery['who'] })} />
      {d.who === 'members' ? <Pick name="Last visit" value={d.lastVisit} options={EMAIL_LAST_VISIT} onPick={(value) => onChange({ lastVisit: value as EmailDelivery['lastVisit'] })} /> : null}
      <Pick name="With the tag" value={d.withTag} options={tags(d.withTag, 'Any tag')} onPick={(withTag) => onChange({ withTag })} />
      <Pick name="Without the tag" value={d.withoutTag} options={tags(d.withoutTag, 'Leave nobody out')} onPick={(withoutTag) => onChange({ withoutTag })} />
      {audience.isError ? <p className="admin-emails__quiet" role="alert">{audience.error.message}</p> : null}
      {who ? (
        <div className="admin-emails__reach" role="status">
          <strong>{n(who.reached)} {who.reached === 1 ? 'person' : 'people'}</strong>
          <span className="admin-emails__quiet">of {n(who.everyone)} who get emails. Always left out: {n(who.unsubscribed)} unsubscribed, {n(who.bounced)} bounced, {n(who.children)} {who.children === 1 ? 'child’s account' : 'children’s accounts'}.</span>
        </div>
      ) : null}
      <Pick name="When" value={d.at ? 'later' : 'now'} options={[['now', 'When I send it'], ['later', 'At a set time']]} onPick={(value) => onChange({ at: value === 'later' ? tomorrow() : null })} />
      {d.at ? (
        <Field name="Date and time, yours">
          {(id) => <input id={id} type="datetime-local" className={INPUT} value={localTime(d.at!)} onChange={(e) => e.target.value && onChange({ at: new Date(e.target.value).toISOString() })} />}
        </Field>
      ) : null}
    </>
  );
}

/** The send itself. Two presses, and the second says how many people. */
function Send({ id, delivery, ready, save }: { id: string; delivery: EmailDelivery; ready: boolean; save: () => Promise<number | null> }) {
  const audience = useEmailAudience(delivery, true);
  const { send } = useEmailSending(id);
  const [sure, setSure] = useState(false);
  const who = audience.data;
  if (!who) return null;
  if (who.notReady) return <p className="admin-emails__quiet">{who.notReady} Send test still works.</p>;
  const people = who.reached;
  async function go() {
    const version = await save();
    if (version === null) return void toast.error('It has to be saved first.');
    send.mutate({ version, people }, { onError: say, onSettled: () => setSure(false) });
  }
  return (
    <div className="admin-emails__send">
      {sure ? (
        <>
          <p>
            Send to <strong>{n(people)} {people === 1 ? 'person' : 'people'}</strong>{delivery.at ? ` on ${moment(delivery.at)}` : ''}? {delivery.at ? 'You can stop it until then.' : 'It waits 10 minutes first, so you can stop it.'}
          </p>
          <div className="admin-emails__row">
            <button type="button" className={SECONDARY} disabled={send.isPending} onClick={() => setSure(false)}>Not yet</button>
            <button type="button" className={PRIMARY} disabled={send.isPending || audience.isFetching} onClick={() => void go()}>{send.isPending ? 'Starting…' : 'Yes, send'}</button>
          </div>
        </>
      ) : (
        <button type="button" className={PRIMARY} disabled={!ready || !people || audience.isPlaceholderData} onClick={() => setSure(true)}>{delivery.at ? 'Schedule' : 'Send to list'}</button>
      )}
    </div>
  );
}

/** After it's approved: getting ready, waiting for its time, or gone. */
function Going({ email }: { email: AdminEmail }) {
  const { stop } = useEmailSending(email.id);
  const people = `${n(email.sentTo ?? 0)} ${email.sentTo === 1 ? 'person' : 'people'}`;
  if (email.status !== 'sent') {
    const late = Boolean(email.sendAt && new Date(email.sendAt) <= new Date());
    return (
      <>
        <h2 className="pds-title">{email.status === 'preparing' ? 'Getting ready' : late ? 'Going out' : 'Scheduled'}</h2>
        <p role="status">
          {email.status === 'preparing' ? 'Handing it to Resend. This takes about a minute, and you can leave this page.' : late ? `On its way to ${people}.` : `Goes to ${people} on ${moment(email.sendAt!)}.`}
        </p>
        {email.problem ? <p className="admin-emails__problems admin-emails__problems--one" role="alert">{email.problem}</p> : null}
        <button type="button" className={SECONDARY} disabled={stop.isPending} onClick={() => stop.mutate(undefined, { onError: say })}>{stop.isPending ? 'Stopping…' : 'Stop it'}</button>
        <p className="admin-emails__quiet">{late ? 'What already went out can’t be taken back. Stop it keeps the rest from going.' : 'Stop it makes this a draft again.'}</p>
      </>
    );
  }
  const totals = [
    ['Opens', n(email.opens)],
    ['Button presses', n(email.presses)],
    ['Came back', email.cameBack === null ? 'After a week' : `${n(email.cameBack)} of ${n(email.away ?? 0)}`],
  ];
  return (
    <>
      <h2 className="pds-title">Sent</h2>
      <p>{email.stopped ? `Stopped partway through ${people}` : `To ${people}`}{email.sentAt ? `, ${moment(email.sentAt)}` : ''}.</p>
      <dl className="admin-emails__totals">
        {totals.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      <p className="admin-emails__quiet">Totals only, never who. Opens are rough: some inboxes hide pictures, and some load them before anyone looks. Came back counts members who had been away a week or more and were in Harvous within a week.</p>
    </>
  );
}

export default function EmailReview({ email, draft, phone, save, onDelivery }: { email: AdminEmail; draft: EmailDraft; phone: boolean; save: () => Promise<number | null>; onDelivery: (part: Partial<EmailDelivery>) => void }) {
  const [person, setPerson] = useState<EmailPerson | null>(null);
  const [height, setHeight] = useState(900);
  const address = useEmailAudience(draft.delivery, true).data?.address ?? '';
  const problems = [...emailProblems(draft), ...deliveryProblems(draft.delivery)];
  const out = renderEmail(draft, { unsubscribeUrl: 'https://harvous.com/newsletter/', address }, fillFor(person?.values ?? {}));
  return (
    <div className="admin-emails__desk">
      <div className="admin-emails__arrives" style={{ width: phone ? 390 : 664 }}>
        <SeeItAs person={person} onPick={setPerson} />
        <p className="admin-emails__inbox">
          <strong>{draft.delivery.fromName}</strong>
          <span>{out.subject}</span>
          <span className="admin-emails__quiet">{draft.preview}</span>
        </p>
        <iframe
          key={`${phone}${person?.id}`}
          className="admin-emails__frame"
          title="The email as it will arrive"
          style={{ height }}
          // No scripts. Same origin only so its height can be read.
          sandbox="allow-same-origin"
          srcDoc={out.html.replaceAll('https://app.harvous.com/images/', `${window.location.origin}/images/`)}
          onLoad={(e) => setHeight(e.currentTarget.contentDocument?.documentElement.scrollHeight ?? 900)}
        />
      </div>
      <aside className="admin-emails__panel admin-emails__panel--review">
        {email.status !== 'draft' ? <Going email={email} /> : (
          <>
            <h2 className="pds-title">Delivery</h2>
            {email.problem ? <p className="admin-emails__problems admin-emails__problems--one" role="alert">{email.problem}</p> : null}
            <Delivery delivery={draft.delivery} onChange={onDelivery} />
            {problems.length ? <ul className="admin-emails__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
            <Send id={email.id} delivery={draft.delivery} ready={!problems.length} save={save} />
          </>
        )}
      </aside>
    </div>
  );
}
