/**
 * The admin's rail (Derek, 2026-12-17, canvas "How the church admin should work", page "The whole
 * admin": B). On desktop it is a column of icons, labels in their tooltips; in the phone drawer the
 * labels show. Go to sits on top, then the inbox with everything waiting, then each section.
 * Support and Discover have no icon of their own: what waits there is in the inbox, and Go to
 * opens either page.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { isPrototypeAdminHomePath, prototypeAdminRouteTo } from '@/lib/prototype-path';
import { useAdminInbox } from '@/hooks/queries/useAdminInbox';
import { ADMIN_GO_TO_EVENT, ADMIN_SECTIONS } from '@/components/react/admin-inbox/admin-sections';
import { useProtoShell } from '../../layouts/proto-shell-context';
import PrototypeSidebarToolbar from './PrototypeSidebarToolbar';
import '@/styles/admin-usage.css';
import '@/styles/admin-rail.css';

const AdminGoTo = lazy(() => import('@/components/react/admin-inbox/AdminGoTo'));

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export default function PrototypeAdminSidebar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { isMobileSidebar } = useProtoShell();
  const inbox = useAdminInbox();
  const [goToOpen, setGoToOpen] = useState(false);

  useEffect(() => {
    const open = () => setGoToOpen(true);
    window.addEventListener(ADMIN_GO_TO_EVENT, open);
    return () => window.removeEventListener(ADMIN_GO_TO_EVENT, open);
  }, []);

  const waiting = inbox.counts.all;
  const homeTo = prototypeAdminRouteTo();
  const goToLabel = `Go to (${isMac ? '⌘' : 'Ctrl+'}K)`;

  return (
    <div className="proto-sidebar-root">
      {isMobileSidebar ? <PrototypeSidebarToolbar variant="drawer" admin /> : null}
      <div className="proto-sidebar-scroll">
        <nav className="proto-admin-sidebar__nav proto-admin-rail" aria-label="Admin sections">
          <button
            type="button"
            className="proto-settings__nav-item proto-admin-rail__goto"
            title={goToLabel}
            aria-label={goToLabel}
            onClick={() => setGoToOpen(true)}
          >
            <span className="proto-settings__nav-icon" aria-hidden>
              <Icon name="magnifying-glass" size={15} />
            </span>
            <span className="proto-settings__nav-title">Go to</span>
          </button>
          <span className="proto-admin-rail__rule" aria-hidden />
          {ADMIN_SECTIONS.filter((s) => s.rail).map((item) => {
            const active =
              item.to === homeTo
                ? isPrototypeAdminHomePath(pathname)
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
            const badge = item.key === 'inbox' && waiting > 0 ? waiting : 0;
            const label = badge ? `${item.label}, ${badge} waiting` : item.label;
            return (
              <Link
                key={item.key}
                to={item.to}
                title={item.label}
                aria-label={label}
                className="proto-settings__nav-item"
                data-active={active ? 'true' : 'false'}
                aria-current={active ? 'page' : undefined}
              >
                <span className="proto-settings__nav-icon proto-admin-sidebar__nav-icon-wrap" aria-hidden>
                  <Icon name={item.icon} size={15} />
                  {badge ? <span className="proto-admin-sidebar__badge">{badge > 99 ? '99+' : badge}</span> : null}
                </span>
                <span className="proto-settings__nav-title">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      {goToOpen ? (
        <Suspense fallback={null}>
          <AdminGoTo onClose={() => setGoToOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
