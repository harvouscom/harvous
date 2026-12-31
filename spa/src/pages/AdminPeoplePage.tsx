/**
 * Admin › People: everybody with an account and everybody who only gets the emails, in one
 * table, with one person open beside it. Picked by Derek 2026-12-31 (canvas "How the church
 * admin should work", page "People and emails", A).
 *
 * It reads who may be emailed and never changes it: until mailings leave Audienceful, stopping
 * somebody's emails has to happen there. Notes are never shown.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import AdminShell from '@/components/react/AdminShell';
import Icon from '@/components/react/Icon';
import ProtoStatusChip from '@/components/react/ProtoStatusChip';
import {
  audiencefulDetails,
  audiencefulTags,
  formatDay,
  formatLastHere,
  personKind,
  personName,
  STATUS_LABEL,
} from '@/components/react/admin-people/person-view';
import {
  PEOPLE_EXPORT_URL,
  useAdminPeople,
  useAdminPerson,
  useAudiencefulImport,
  usePersonTag,
  type AdminPerson,
  type ContactStatus,
  type PeopleFilter,
} from '@/hooks/queries/useAdminPeople';
import { useHarvousAdminCheck } from '@/hooks/queries/useVotdPreview';
import { prototypeAdminPeopleRouteTo } from '@/lib/prototype-path';
import { toast } from '@/utils/toast';
import '@/styles/admin-people.css';

const FILTERS: Array<[PeopleFilter, string]> = [
  ['all', 'Everyone'],
  ['members', 'Members'],
  ['email-only', 'Email only'],
  ['unsubscribed', 'Unsubscribed'],
  ['bounced', 'Bounced'],
];

const SECONDARY = 'proto-settings-btn proto-settings-btn--secondary';
const say = (error: unknown) => toast.error(error instanceof Error ? error.message : 'That didn’t work');

const StatusChip = ({ status }: { status: ContactStatus }) => (
  <span className="admin-people__tag" data-status={status}>
    {STATUS_LABEL[status] ?? status}
  </span>
);

const Details = ({ rows }: { rows: Array<[string, string]> }) => (
  <dl>
    {rows.map(([term, value]) => (
      <div key={term} style={{ display: 'contents' }}>
        <dt>{term}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

function PersonPanel({ person, onClose }: { person: AdminPerson; onClose: () => void }) {
  const change = usePersonTag(person.id);
  const [tag, setTag] = useState('');
  const theirs = audiencefulTags(person.audienceful);
  const fromAudienceful = audiencefulDetails(person.audienceful);
  const source = Object.entries(person.signupAttribution ?? {}).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`);

  function add(event: FormEvent) {
    event.preventDefault();
    if (tag.trim()) change.mutate({ tag: tag.trim(), on: true }, { onSuccess: () => setTag(''), onError: say });
  }

  return (
    <>
      <div className="admin-people__panel-head">
        <div>
          <h2 className="pds-title">{personName(person)}</h2>
          <p className="admin-people__quiet">{person.email}</p>
        </div>
        <button type="button" className={SECONDARY} onClick={onClose}>
          Close
        </button>
      </div>
      <div className="admin-people__tags">
        <StatusChip status={person.status} />
        {person.tags.map((name) => (
          <span key={name} className="admin-people__tag">
            {name}
            {/* One Audienceful still holds would come straight back with the next copy. */}
            {theirs.has(name.toLowerCase()) ? null : (
              <button type="button" aria-label={`Remove the tag ${name}`} disabled={change.isPending} onClick={() => change.mutate({ tag: name, on: false }, { onError: say })}>
                <Icon name="xmark" size={10} />
              </button>
            )}
          </span>
        ))}
      </div>
      <form className="admin-people__add" onSubmit={add}>
        <input className="proto-settings-field__input" aria-label="New tag" placeholder="New tag" value={tag} maxLength={60} onChange={(e) => setTag(e.target.value)} />
        <button type="submit" className={SECONDARY} disabled={!tag.trim() || change.isPending}>
          Add tag
        </button>
      </form>
      <section>
        <h3>In Harvous</h3>
        {person.userId ? (
          <Details
            rows={[
              ['Kind', personKind(person)],
              ['Joined', formatDay(person.joinedAt)],
              ['Last here', formatLastHere(person.lastActiveAt)],
              ['Church', person.churchName || '—'],
              ['Address confirmed', person.emailVerified == null ? 'Not known' : person.emailVerified ? 'Yes' : 'No'],
              ...(source.length ? [['Came from', source.join(', ')] as [string, string]] : []),
            ]}
          />
        ) : (
          <p className="admin-people__quiet">No account. On the email list since {formatDay(person.createdAt)}.</p>
        )}
      </section>
      <section>
        <h3>From Audienceful</h3>
        {fromAudienceful.length ? <Details rows={fromAudienceful} /> : <p className="admin-people__quiet">Nothing copied from there.</p>}
      </section>
    </>
  );
}

function AudiencefulPanel() {
  const run = useAudiencefulImport();
  const report = run.data;
  const count = (n: number) => n.toLocaleString();

  return (
    <div className="admin-people__card">
      <h2 className="pds-title">Copy from Audienceful</h2>
      <p className="admin-people__quiet">
        Counting changes nothing. Copying brings over everyone and all their tags and details, and never turns an unsubscribe back on. Neither one sends an
        email or changes Audienceful.
      </p>
      {report ? (
        <>
          <Details
            rows={[
              [report.dryRun ? 'In Audienceful' : 'Copied', `${count(report.audienceful.people)} people`],
              ...Object.entries(report.audienceful.byStatus).map(([status, n]) => [`Marked “${status.replace(/_/g, ' ')}”`, count(n)] as [string, string]),
              ['New to this list', count(report.added)],
              ['Members it lacks', count(report.membersAdded)],
              ['Tags', Object.entries(report.audienceful.tags).map(([tag, n]) => `${tag} (${count(n)})`).join(', ') || 'None'],
              ['Details kept', report.audienceful.fields.map((field) => field.replace(/_/g, ' ')).join(', ') || 'None'],
            ]}
          />
          {report.audienceful.byStatus.unsubscribed ? null : (
            <p className="admin-people__quiet" role="alert">
              Audienceful listed nobody as unsubscribed. If its People page shows some, they have to come from its CSV export before anything is sent.
            </p>
          )}
        </>
      ) : null}
      <div className="admin-people__bar">
        <button type="button" className={SECONDARY} disabled={run.isPending} onClick={() => run.mutate({ apply: false }, { onError: say })}>
          {run.isPending ? 'Working…' : 'Count people'}
        </button>
        {report?.dryRun ? (
          <button
            type="button"
            className="proto-settings-btn proto-ink-on-accent"
            disabled={run.isPending}
            onClick={() => run.mutate({ apply: true }, { onSuccess: () => toast.success('Everyone is copied over'), onError: say })}
          >
            Copy everyone
          </button>
        ) : null}
      </div>
    </div>
  );
}

const PAGE = 100;

function People() {
  const navigate = useNavigate();
  const { person: openId = null } = useSearch({ strict: false }) as { person?: string };
  const [typed, setTyped] = useState('');
  const [find, setFind] = useState({ q: '', filter: 'all' as PeopleFilter, tag: '', limit: PAGE });
  const [showCopy, setShowCopy] = useState(false);
  const list = useAdminPeople(find);
  const open = useAdminPerson(openId);
  const data = list.data;

  useEffect(() => {
    const timer = setTimeout(() => setFind((f) => (f.q === typed.trim() ? f : { ...f, q: typed.trim(), limit: PAGE })), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const show = (person?: string) => void navigate({ to: prototypeAdminPeopleRouteTo(), search: person ? { person } : {} } as never);
  const counts: Partial<Record<PeopleFilter, number>> = data
    ? { all: data.counts.all, members: data.counts.members, 'email-only': data.counts.all - data.counts.members, unsubscribed: data.counts.unsubscribed, bounced: data.counts.bounced }
    : {};

  return (
    <div className="admin-people">
      <div className="admin-people__bar">
        <input type="search" className="proto-settings-field__input" aria-label="Find people" placeholder="A name, an email, a tag…" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button type="button" className={SECONDARY} aria-expanded={showCopy} onClick={() => setShowCopy((on) => !on)}>
          Audienceful
        </button>
        <a className={SECONDARY} style={{ textDecoration: 'none' }} href={PEOPLE_EXPORT_URL} download>
          Export
        </a>
      </div>
      {showCopy ? <AudiencefulPanel /> : null}
      <div className="admin-people__bar">
        <div className="proto-chip-bar" role="group" aria-label="Show">
          {FILTERS.map(([key, name]) => (
            <button
              key={key}
              type="button"
              aria-pressed={find.filter === key}
              className={`proto-chip${find.filter === key ? ' proto-chip--selected' : ''}`}
              onClick={() => setFind((f) => ({ ...f, filter: key, limit: PAGE }))}
            >
              {name} {counts[key]?.toLocaleString()}
            </button>
          ))}
        </div>
        {data?.tags.length ? (
          <select className="proto-settings-field__input" aria-label="Tag" value={find.tag} onChange={(e) => setFind((f) => ({ ...f, tag: e.target.value, limit: PAGE }))}>
            <option value="">Any tag</option>
            {data.tags.map(({ tag, people }) => (
              <option key={tag} value={tag}>
                {tag} ({people.toLocaleString()})
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="admin-people__layout" data-open={openId ? 'true' : 'false'}>
        <div className="admin-people__list">
          {list.isError ? <p className="admin-people__quiet" role="alert">{list.error.message}</p> : null}
          {list.isLoading ? <p className="admin-people__quiet">Loading…</p> : null}
          {data && !data.people.length ? (
            <p className="admin-people__quiet">{data.counts.all ? 'Nobody matches that.' : 'Nobody is on the list yet. Copy them over from Audienceful to begin.'}</p>
          ) : null}
          {data?.people.length ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col" className="admin-people__extra">Kind</th>
                  <th scope="col" className="admin-people__extra">Tags</th>
                  <th scope="col">Emails</th>
                  <th scope="col" className="admin-people__extra">Last here</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.id} data-open={p.id === openId ? 'true' : undefined} onClick={() => show(p.id)}>
                    <th scope="row">
                      <button type="button" className="admin-people__person" aria-expanded={p.id === openId}>
                        <strong>{personName(p)}</strong>
                        {personName(p) === p.email ? null : <span className="admin-people__quiet">{p.email}</span>}
                      </button>
                    </th>
                    <td className="admin-people__extra">{personKind(p)}</td>
                    <td className="admin-people__extra">
                      <div className="admin-people__tags">
                        {p.tags.map((tag) => (
                          <span key={tag} className="admin-people__tag">{tag}</span>
                        ))}
                      </div>
                    </td>
                    <td><StatusChip status={p.status} /></td>
                    <td className="admin-people__extra">{formatLastHere(p.lastActiveAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {data && data.matching > data.people.length ? (
            <div className="admin-people__bar" style={{ marginTop: 16 }}>
              <button type="button" className={SECONDARY} onClick={() => setFind((f) => ({ ...f, limit: f.limit + PAGE }))}>
                Show more
              </button>
              <span className="admin-people__quiet">
                {data.people.length.toLocaleString()} of {data.matching.toLocaleString()}
              </span>
            </div>
          ) : null}
        </div>
        {openId ? (
          <aside className="admin-people__card admin-people__panel" aria-label="Person">
            {open.data ? (
              <PersonPanel key={open.data.id} person={open.data} onClose={() => show()} />
            ) : (
              <>
                <p className="admin-people__quiet">{open.isError ? open.error.message : 'Loading…'}</p>
                <button type="button" className={SECONDARY} onClick={() => show()}>Close</button>
              </>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

export default function AdminPeoplePage() {
  const navigate = useNavigate();
  const admin = useHarvousAdminCheck();

  useEffect(() => {
    if (admin.isError || (admin.isSuccess && !admin.data?.isAdmin)) navigate({ to: '/' });
  }, [admin.isError, admin.isSuccess, admin.data, navigate]);

  if (admin.isLoading || !admin.isSuccess) return <ProtoStatusChip visible variant="syncing" label="Loading…" />;
  if (!admin.data?.isAdmin) return null;

  return (
    <AdminShell title="People" subtitle="Everyone with an account, and everyone who only gets the emails.">
      <People />
    </AdminShell>
  );
}
