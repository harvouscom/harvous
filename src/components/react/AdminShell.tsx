import type { ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { hqPlaceFor } from './hq/hq-places';
import '@/styles/admin-usage.css';

/**
 * A page of Harvous HQ: the place's name, its tabs when it has more than one page, then the page.
 * The place comes from the address, so a page cannot sit under the wrong heading.
 */
export default function AdminShell({
  title,
  subtitle,
  children,
}: {
  /** Omit when the page draws its own heading (a church's page under Churches). */
  title?: string;
  /** Shown beside the heading on a place with one page. */
  subtitle?: string;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { place, page } = hqPlaceFor(pathname);
  const tabs = place.pages.length > 1 ? place.pages : [];

  return (
    <div className="hq-page">
      {title ? (
        <header className="hq-page__head">
          <h1 className="hq-page__title">{place.label}</h1>
          {tabs.length ? (
            <nav className="hq-seg" aria-label={`${place.label} pages`}>
              {tabs.map((tab) => (
                <Link
                  key={tab.key}
                  to={tab.to as never}
                  className="hq-seg__item"
                  data-active={tab === page}
                  aria-current={tab === page ? 'page' : undefined}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          ) : subtitle ? (
            <p className="hq-page__sub">{subtitle}</p>
          ) : null}
        </header>
      ) : null}
      <div className="hq-page__body">{children}</div>
    </div>
  );
}
