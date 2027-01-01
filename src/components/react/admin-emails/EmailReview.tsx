/** The last look: the real email, as one person would get it, and who it's from, who gets it and when. */
import { useId, useState, type ReactNode } from 'react';
import { useEmailAudience, useEmailPeople, type AdminEmail, type EmailPerson } from '@/hooks/queries/useAdminEmails';
import { emailProblems, fillFor, renderEmail, type EmailDraft } from '@/utils/email-blocks';
import { deliveryProblems, EMAIL_LAST_VISIT, EMAIL_WHO, type EmailDelivery } from '@/utils/email-delivery';

const INPUT = 'proto-settings-field__input';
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

export default function EmailReview({ draft, phone, sent, onDelivery }: { draft: EmailDraft; phone: boolean; sent: AdminEmail | null; onDelivery: (part: Partial<EmailDelivery>) => void }) {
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
        <h2 className="pds-title">{sent ? 'Sent' : 'Delivery'}</h2>
        {sent ? (
          <p>
            {sent.sentAt ? `${new Date(sent.sentAt).toLocaleDateString(undefined, { dateStyle: 'long' })}, to ` : 'To '}
            {n(sent.sentTo ?? 0)} people.
          </p>
        ) : (
          <>
            <Delivery delivery={draft.delivery} onChange={onDelivery} />
            {problems.length ? <ul className="admin-emails__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
            <p className="admin-emails__quiet">Sending to the list isn’t on yet. Send test emails only you.</p>
          </>
        )}
      </aside>
    </div>
  );
}
