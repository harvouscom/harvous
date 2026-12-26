import type { ReactNode } from 'react';
import { SettingsIntro } from '../../../spa/src/pages/prototype/settings/SettingsShell';
import '@/styles/admin-usage.css';

export default function AdminShell({
  title,
  subtitle,
  children,
}: {
  /** Omit when the page draws its own heading (a church's page under Churches). */
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="admin-page">
      <div className="admin-page__content-wrap">
        <article className="admin-page__paper">
          {title ? (
            <header className="admin-page__header">
              <h1 className="pds-title-xl admin-page__title">{title}</h1>
              {subtitle ? <SettingsIntro>{subtitle}</SettingsIntro> : null}
            </header>
          ) : null}
          {children}
        </article>
      </div>
    </div>
  );
}
