/**
 * The two church-record forms on /admin/churches: registering a church by hand (from "Add a
 * church" or a lead's Register), and editing a registered church's name, place and directory link.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  useClerkOrgs,
  useRegisterChurch,
  useUpdateAdminChurch,
  useRefreshAdminChurchHmc,
  searchAdminHmcChurches,
  type AdminChurch,
} from '@/hooks/queries/useAdminChurches';
import HmcChurchPicker, { type HmcChurchPick } from '../HmcChurchPicker';

export function RegisterChurchForm({
  onRegistered,
  initialPick = null,
}: {
  onRegistered: (churchId: string) => void;
  /** From a lead row: the directory church to register, already picked. */
  initialPick?: HmcChurchPick | null;
}) {
  const register = useRegisterChurch();
  const clerkOrgs = useClerkOrgs();
  const [orgId, setOrgId] = useState('');
  const [hmcPick, setHmcPick] = useState<HmcChurchPick | null>(initialPick);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [country, setCountry] = useState('');

  const searchHmc = useCallback((q: string, st: string) => searchAdminHmcChurches(q, st), []);

  /** Selecting an org prefills the church name with the Clerk org's name when unlinked. */
  const handleSelectOrg = (nextOrgId: string) => {
    setOrgId(nextOrgId);
    const picked = clerkOrgs.data?.orgs.find((org) => org.id === nextOrgId);
    if (picked && !hmcPick && !name.trim()) setName(picked.name);
  };

  const selectable = (clerkOrgs.data?.orgs ?? []).filter((org) => !org.registered);
  const clerkError = clerkOrgs.isError ? (clerkOrgs.error as Error).message : null;
  const linked = Boolean(hmcPick);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId.trim()) return;
    if (hmcPick) {
      register.mutate(
        { orgId: orgId.trim(), hmcChurchId: hmcPick.id },
        {
          onSuccess: (data) => {
            window.toast?.success(`Registered — linked to Here’s My Church (${data.church.name})`);
            setOrgId('');
            setHmcPick(null);
            setName('');
            setCity('');
            setState('');
            setCountry('');
            onRegistered(data.church.id);
          },
          onError: (err) => window.toast?.error(err.message),
        },
      );
      return;
    }
    if (!name.trim()) return;
    register.mutate(
      {
        orgId: orgId.trim(),
        name: name.trim(),
        city: city.trim() || undefined,
        state: state.trim() || undefined,
        country: country.trim() || undefined,
      },
      {
        onSuccess: (data) => {
          window.toast?.success(`Registered — Clerk org: ${data.clerkOrg.name}`);
          setOrgId('');
          setName('');
          setCity('');
          setState('');
          setCountry('');
          onRegistered(data.church.id);
        },
        onError: (err) => window.toast?.error(err.message),
      },
    );
  };

  return (
    <form className="admin-publish__form admin-churches__form-flat" onSubmit={onSubmit}>
      <div className="admin-publish__field">
        <label className="admin-publish__label" htmlFor="church-org-id">
          Clerk organization
        </label>
        {clerkError ? (
          <p className="admin-publish__message admin-publish__message--error">{clerkError}</p>
        ) : (
          <select
            id="church-org-id"
            className="admin-publish__select"
            value={orgId}
            onChange={(e) => handleSelectOrg(e.target.value)}
            required
            disabled={clerkOrgs.isLoading}
          >
            <option value="">{clerkOrgs.isLoading ? 'Loading organizations…' : 'Select an organization…'}</option>
            {selectable.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
                {typeof org.memberCount === 'number' ? ` · ${org.memberCount}/20 staff` : ''}
              </option>
            ))}
          </select>
        )}
        {!clerkError && !clerkOrgs.isLoading && selectable.length === 0 ? (
          <p className="admin-publish__message">
            No unregistered organizations. Create one in the Clerk dashboard first.
          </p>
        ) : null}
      </div>

      <div className="admin-publish__field">
        <span className="admin-publish__label">Here’s My Church (source of truth)</span>
        <p className="admin-churches__hint admin-churches__hint--spaced">
          Prefer linking a directory church so name and location stay accurate for same-name campuses.
        </p>
        {hmcPick ? (
          <div className="admin-churches__stack">
            <p className="admin-churches__strong">{hmcPick.name}</p>
            <p className="admin-churches__hint">
              {[hmcPick.city, hmcPick.state].filter(Boolean).join(', ')} · <code>{hmcPick.id}</code>
            </p>
            <button type="button" className="admin-action-btn" onClick={() => setHmcPick(null)}>
              Clear HMC link
            </button>
          </div>
        ) : (
          <HmcChurchPicker variant="admin" onSearch={searchHmc} onPick={setHmcPick} />
        )}
      </div>

      {!linked ? (
        <>
          <div className="admin-publish__field">
            <label className="admin-publish__label" htmlFor="church-name">
              Church name (manual fallback)
            </label>
            <input
              id="church-name"
              className="admin-publish__input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required={!linked}
              maxLength={100}
            />
          </div>
          <div className="admin-publish__field">
            <label className="admin-publish__label" htmlFor="church-city">
              City / State / Country
            </label>
            <div className="admin-churches__inline">
              <input
                id="church-city"
                className="admin-publish__input"
                data-grow=""
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
              />
              <input
                className="admin-publish__input"
                data-grow=""
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="State"
                aria-label="State"
              />
              <input
                className="admin-publish__input"
                data-grow=""
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Country"
                aria-label="Country"
              />
            </div>
          </div>
        </>
      ) : null}

      <button
        type="submit"
        className="admin-action-btn admin-action-btn--emphasis"
        disabled={register.isPending || !orgId || (!hmcPick && !name.trim())}
      >
        {register.isPending ? 'Registering…' : 'Register church'}
      </button>
    </form>
  );
}

export function EditChurchDetailsForm({ church }: { church: AdminChurch }) {
  const update = useUpdateAdminChurch(church.id);
  const refreshHmc = useRefreshAdminChurchHmc(church.id);
  const linked = Boolean(church.hmcChurchId);
  const [name, setName] = useState(church.name);
  const [city, setCity] = useState(church.city ?? '');
  const [state, setState] = useState(church.state ?? '');
  const [country, setCountry] = useState(church.country ?? '');

  useEffect(() => {
    setName(church.name);
    setCity(church.city ?? '');
    setState(church.state ?? '');
    setCountry(church.country ?? '');
  }, [church.id, church.name, church.city, church.state, church.country, church.hmcChurchId]);

  const searchHmc = useCallback((q: string, st: string) => searchAdminHmcChurches(q, st), []);

  const dirty =
    !linked &&
    (name.trim() !== church.name.trim() ||
      (city.trim() || '') !== (church.city ?? '') ||
      (state.trim() || '') !== (church.state ?? '') ||
      (country.trim() || '') !== (church.country ?? ''));

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (linked || !name.trim()) return;
    update.mutate(
      {
        name: name.trim(),
        city: city.trim() || null,
        state: state.trim() || null,
        country: country.trim() || null,
      },
      {
        onSuccess: () => window.toast?.success('Church details saved'),
        onError: (err) => window.toast?.error(err.message),
      },
    );
  };

  return (
    <div className="admin-churches__stack">
      {linked ? (
        <div className="admin-churches__stack">
          <p className="admin-churches__hint">
            Linked to Here’s My Church — name and location refresh from the directory.
          </p>
          <p className="admin-churches__flush">
            <strong>{church.name}</strong>
          </p>
          <p className="admin-churches__hint">
            {[church.city, church.state].filter(Boolean).join(', ') || 'No location'} ·{' '}
            <code>{church.hmcChurchId}</code>
          </p>
          <div className="admin-churches__inline">
            <button
              type="button"
              className="admin-action-btn admin-action-btn--emphasis"
              disabled={refreshHmc.isPending}
              onClick={() =>
                refreshHmc.mutate(undefined, {
                  onSuccess: () => window.toast?.success('Refreshed from Here’s My Church'),
                  onError: (err) => window.toast?.error(err.message),
                })
              }
            >
              {refreshHmc.isPending ? 'Refreshing…' : 'Refresh from Here’s My Church'}
            </button>
            <button
              type="button"
              className="admin-action-btn"
              disabled={update.isPending}
              onClick={() =>
                update.mutate(
                  { hmcChurchId: null },
                  {
                    onSuccess: () => window.toast?.success('Unlinked from Here’s My Church'),
                    onError: (err) => window.toast?.error(err.message),
                  },
                )
              }
            >
              Unlink
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="admin-churches__hint">
            Link a Here’s My Church record (preferred) or edit name/location manually.
          </p>
          <HmcChurchPicker
            variant="admin"
            initialRegion={church.state ?? ''}
            onSearch={searchHmc}
            onPick={(pick) =>
              update.mutate(
                { hmcChurchId: pick.id },
                {
                  onSuccess: () => window.toast?.success(`Linked to ${pick.name}`),
                  onError: (err) => window.toast?.error(err.message),
                },
              )
            }
          />
          <form onSubmit={onSubmit} className="admin-churches__stack">
            <div className="admin-publish__field">
              <label className="admin-publish__label" htmlFor={`church-edit-name-${church.id}`}>
                Church name
              </label>
              <input
                id={`church-edit-name-${church.id}`}
                className="admin-publish__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
              />
            </div>
            <div className="admin-publish__field">
              <label className="admin-publish__label" htmlFor={`church-edit-city-${church.id}`}>
                City / State / Country
              </label>
              <div className="admin-churches__inline">
                <input
                  id={`church-edit-city-${church.id}`}
                  className="admin-publish__input"
                  data-grow=""
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                />
                <input
                  className="admin-publish__input"
                  data-grow=""
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="State"
                  aria-label="State"
                />
                <input
                  className="admin-publish__input"
                  data-grow=""
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Country"
                  aria-label="Country"
                />
              </div>
            </div>
            <button
              type="submit"
              className="admin-action-btn admin-action-btn--emphasis"
              disabled={!dirty || update.isPending || !name.trim()}
              data-align-start=""
            >
              {update.isPending ? 'Saving…' : 'Save details'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
