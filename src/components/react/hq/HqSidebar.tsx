/** Harvous HQ's places: down the left on a computer, a floating bar at the bottom on a phone. */
import { useEffect, useRef, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import HqIcon, { HqLogo } from './HqIcon';
import { HQ_PLACES, hqPlaceFor, openAdminGoTo } from './hq-places';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const GO_TO_KEYS = isMac ? '⌘K' : 'Ctrl K';

type Props = { waiting: number; problems: number; name: string };

const problemsLabel = (n: number) => `${n} open ${n === 1 ? 'problem' : 'problems'}`;

export function HqSidebar({ waiting, problems, name }: Props) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const here = hqPlaceFor(pathname).place.key;

  return (
    <nav className="hq-side" aria-label="Harvous HQ">
      <div className="hq-side__brand">
        <HqLogo />
        <span>Harvous HQ</span>
      </div>
      <button type="button" className="hq-side__goto" onClick={openAdminGoTo}>
        <HqIcon name="search" size={16} />
        <span>Go to</span>
        <kbd className="hq-kbd">{GO_TO_KEYS}</kbd>
      </button>
      <ul className="hq-side__places">
        {HQ_PLACES.map((place) => (
          <li key={place.key}>
            <Link
              to={place.pages[0].to as never}
              className="hq-side__place"
              data-active={here === place.key}
              aria-current={here === place.key ? 'page' : undefined}
            >
              <HqIcon name={place.icon} />
              <span>{place.label}</span>
              {place.key === 'inbox' && waiting > 0 ? (
                <span className="hq-side__count" aria-label={`${waiting} waiting`}>
                  {waiting}
                </span>
              ) : null}
              {place.key === 'system' && problems > 0 ? (
                <span className="hq-side__dot" role="img" aria-label={problemsLabel(problems)} />
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
      <div className="hq-side__foot">
        <span className="hq-avatar" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <span className="hq-side__name">{name}</span>
        <Link to={prototypeHomeRouteTo()} className="hq-side__open">
          Open app
          <HqIcon name="out" size={14} />
        </Link>
      </div>
    </nav>
  );
}

export function HqPhoneBar({ waiting, problems }: Omit<Props, 'name'>) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const here = hqPlaceFor(pathname).place;
  const [more, setMore] = useState(false);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => setMore(false), [pathname]);
  useEffect(() => {
    if (!more) return undefined;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setMore(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [more]);

  return (
    <nav className="hq-phone" aria-label="Harvous HQ" ref={ref}>
      {more ? (
        <div className="hq-phone__more" id="hq-phone-more">
          <button
            type="button"
            onClick={() => {
              setMore(false);
              openAdminGoTo();
            }}
          >
            <HqIcon name="search" />
            Go to
          </button>
          {HQ_PLACES.filter((p) => !p.phone).map((place) => (
            <Link key={place.key} to={place.pages[0].to as never} aria-current={here === place ? 'page' : undefined}>
              <HqIcon name={place.icon} />
              {place.label}
              {place.key === 'system' && problems > 0 ? (
                <span className="hq-side__dot" role="img" aria-label={problemsLabel(problems)} />
              ) : null}
            </Link>
          ))}
          <Link to={prototypeHomeRouteTo()}>
            <HqIcon name="out" />
            Open app
          </Link>
        </div>
      ) : null}
      {HQ_PLACES.filter((p) => p.phone).map((place) => (
        <Link
          key={place.key}
          to={place.pages[0].to as never}
          className="hq-phone__item"
          aria-label={place.key === 'inbox' && waiting > 0 ? `${place.label}, ${waiting} waiting` : place.label}
          aria-current={here === place ? 'page' : undefined}
          data-active={here === place}
        >
          <HqIcon name={place.icon} size={22} />
        </Link>
      ))}
      <button
        type="button"
        className="hq-phone__item"
        aria-label="More"
        aria-expanded={more}
        aria-controls="hq-phone-more"
        data-active={!here.phone}
        onClick={() => setMore((v) => !v)}
      >
        <HqIcon name="dots" size={22} />
      </button>
    </nav>
  );
}
