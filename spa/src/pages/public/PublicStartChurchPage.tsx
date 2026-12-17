/**
 * /churches/start — "Bring your church to Harvous", the door harvous.com's churches page links to.
 *
 * Staff find their church here, before they have an account: a Here's My Church lookup on the
 * page itself, so the step after sign-up is already done. The pick waits in localStorage
 * (church-bring-flag.ts) and Settings › My Church takes it as their church, with the request form
 * open under it. Signed in, this page goes straight on to My Church, where the same lookup lives.
 *
 * The look is harvous.com's churches page: white, a centered headline, the pill breadcrumb, and a
 * soft colour stage holding the card. Chosen by Derek (Dec 17 2026, canvas "How a church starts on
 * Harvous": C's search in A's look), replacing the cream letter of Oct 30.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuth } from '@clerk/clerk-react';
import { api, APIError } from '../../lib/api';
import { writePendingAuthRedirect } from '../../lib/pending-auth-redirect';
import {
  markChurchBringRequested,
  saveChurchStartPick,
  type ChurchStartPick,
} from '../../lib/church-bring-flag';
import { HMC_COUNTRIES, getHmcCountry, getHmcRegionsForCountry } from '@/utils/hmc-directory';
import { resolveDefaultHmcCountry, setLastHmcPickerCountry } from '@/utils/hmc-default-country';
import '../../styles/church-start.css';

const DESTINATION = '/prototype/settings/church';
const SITE_FORM = 'https://harvous.com/for/churches/#interest';

/** What happens, in the order it happens. */
const STEPS = [
  { title: 'Find your church', meta: 'From the Here’s My Church directory' },
  { title: 'Make your account', meta: 'Free, and yours whether or not your church joins' },
  { title: 'We set it up with you', meta: 'Team, channels and service times, on a 30-day pilot' },
] as const;

async function searchDirectory(q: string, state: string): Promise<ChurchStartPick[]> {
  const params = new URLSearchParams({ q, state });
  const data = await api.get<{ results: ChurchStartPick[] }>(
    `/api/church-applications/directory-search?${params.toString()}`,
  );
  return data.results ?? [];
}

function placeOf(row: ChurchStartPick): string {
  return row.city ? [row.city, row.state].filter(Boolean).join(', ') : [row.address, row.state].filter(Boolean).join(', ');
}

function ChurchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2v6M9 5h6" />
      <path d="M5 22V12l7-4 7 4v10" />
      <path d="M10 22v-5h4v5" />
    </svg>
  );
}

export default function PublicStartChurchPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();

  const [country, setCountry] = useState(() => resolveDefaultHmcCountry());
  const [region, setRegion] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ChurchStartPick[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ChurchStartPick | null>(null);

  const regions = useMemo(() => getHmcRegionsForCountry(country), [country]);
  const regionNoun = getHmcCountry(country)?.regionNoun.one ?? 'region';

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      markChurchBringRequested();
      void navigate({ to: DESTINATION as never, replace: true });
    }
  }, [isLoaded, isSignedIn, navigate]);

  useEffect(() => {
    const q = query.trim();
    if (!region || q.length < 2 || picked) {
      setResults([]);
      setSearchError(null);
      return;
    }
    let cancelled = false;
    const handle = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      searchDirectory(q, region)
        .then((rows) => {
          if (!cancelled) setResults(rows.map((row) => ({ ...row, country })));
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setResults([]);
          setSearchError(
            error instanceof APIError && error.status === 429
              ? 'Too many searches at once. Wait a moment and try again.'
              : 'The directory isn’t answering right now. Try again, or continue without it.',
          );
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query, region, country, picked]);

  const goOn = (toSignIn: boolean) => {
    if (picked) saveChurchStartPick(picked);
    markChurchBringRequested();
    // Back to this page, which forwards on: auth only returns to allowlisted public paths
    // (pending-auth-redirect.ts), and a settings URL is not one.
    const back = `${window.location.origin}/churches/start`;
    writePendingAuthRedirect(back);
    void navigate({ to: `/${toSignIn ? 'sign-in' : 'sign-up'}?redirect_url=${encodeURIComponent(back)}` as never });
  };

  if (!isLoaded || isSignedIn) {
    return <div className="cs-loading page-loading" />;
  }

  const q = query.trim();
  const noMatches = !searching && !searchError && region && q.length >= 2 && results.length === 0 && !picked;

  return (
    <>
      <title>Bring your church to Harvous</title>
      <div className="cs-site">
        <a href="https://harvous.com" className="cs-site__logo" aria-label="Harvous">
          <img src="/images/icons/icon-192.png" alt="" width={32} height={32} />
          <span>Harvous</span>
        </a>

        <p className="cs-site__crumb">
          <span>For pastors and church staff</span>
          <span className="cs-site__crumb-tag">30-day pilot, set up with you</span>
        </p>
        <h1 className="cs-site__headline">Bring your church to Harvous.</h1>
        <p className="cs-site__pitch">
          Plan what each ministry teaches. Publish it to the people who attend. They study it in their own notes, and
          keep them.
        </p>

        <div className="cs-site__stage">
          <div className="cs-site__card">
            {picked ? (
              <div className="cs-site__picked">
                <span className="cs-site__tile">
                  <ChurchIcon />
                </span>
                <span className="cs-site__result-text">
                  <span className="cs-site__result-name">{picked.name}</span>
                  <span className="cs-site__result-meta">{placeOf(picked)}</span>
                </span>
                <button type="button" className="cs-site__link" onClick={() => setPicked(null)}>
                  Change
                </button>
              </div>
            ) : (
              <>
                <p className="cs-site__label" id="cs-which">Which church?</p>
                <div className="cs-site__where">
                  <label className="cs-site__select">
                    <span className="sr-only">Country</span>
                    <select
                      value={country}
                      onChange={(e) => {
                        setCountry(e.target.value);
                        setLastHmcPickerCountry(e.target.value);
                        setRegion('');
                      }}
                    >
                      {HMC_COUNTRIES.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="cs-site__select">
                    <span className="sr-only">{regionNoun}</span>
                    <select value={region} onChange={(e) => setRegion(e.target.value)}>
                      <option value="">{`Pick a ${regionNoun}`}</option>
                      {regions.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="cs-site__search">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-4-4" />
                  </svg>
                  <span className="sr-only">Church name</span>
                  <input
                    type="search"
                    value={query}
                    aria-describedby="cs-which"
                    disabled={!region}
                    placeholder={region ? 'Start typing your church’s name' : `Pick a ${regionNoun} first`}
                    autoComplete="off"
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                {searching ? <p className="cs-site__status" role="status">Searching…</p> : null}
                {searchError ? <p className="cs-site__status">{searchError}</p> : null}
                {results.length ? (
                  <ul className="cs-site__results" aria-label="Churches">
                    {results.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          className="cs-site__result"
                          onClick={() => {
                            setPicked(row);
                            setResults([]);
                          }}
                        >
                          <span className="cs-site__tile">
                            <ChurchIcon />
                          </span>
                          <span className="cs-site__result-text">
                            <span className="cs-site__result-name">{row.name}</span>
                            <span className="cs-site__result-meta">{placeOf(row)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {noMatches ? (
                  <p className="cs-site__status">{`No churches match “${q}” there. Continue, and add it by hand after you sign up.`}</p>
                ) : null}
              </>
            )}

            <div className="cs-site__foot">
              <span className="cs-site__next">
                {picked
                  ? 'Next: make your account, then tell us your role.'
                  : 'Not listed? Continue, and add it by hand after you sign up.'}
              </span>
              <button type="button" className="cs-site__primary" onClick={() => goOn(false)}>
                Continue
              </button>
            </div>
          </div>

          <ol className="cs-site__steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="cs-site__num">{i + 1}</span>
                <span>
                  <span className="cs-site__step-title">{step.title}</span>
                  <span className="cs-site__step-meta">{step.meta}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <p className="cs-site__after">
          <button type="button" className="cs-site__quiet" onClick={() => goOn(true)}>
            I already have an account
          </button>
          <span aria-hidden> · </span>
          Questions first? <a href={SITE_FORM}>Tell us about your church</a>
        </p>
      </div>
    </>
  );
}
