import { lazy, Suspense, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import { prototypeHref, prototypeSettingsAccountRouteTo, prototypeSettingsRouteTo } from '@/lib/prototype-path';
import { readSettingsOpenerPath } from '../../../lib/prototype-settings-opener';
import { useProtoShell } from '../../../layouts/proto-shell-context';
import { prefetchSettingsCategoryChunks } from './prefetch-settings-chunks';
import { isSettingsCloseBlocked } from './settings-close-guard';
import { useSettingsCategories } from './settingsCategories';
import { playSound } from '@/utils/sounds';
import { HARVOUS_4 } from '@/lib/harvous-4';
import { PLACES, PLACE_PARAM, placeAt } from '../../harvous4/settings/places';
import { useGoToPlace } from '../../harvous4/settings/useGoToPlace';

const PlaceBack = HARVOUS_4 ? lazy(() => import('../../harvous4/settings/PlaceBack')) : null;

function isSettingsIndexPath(pathname: string) {
  const settingsRoot = prototypeSettingsRouteTo();
  return pathname === settingsRoot || pathname === `${settingsRoot}/`;
}

/** Shown in the settings Outlet when a child path doesn't match (avoids bare "Not Found"). */
export function PrototypeSettingsNotFound() {
  return <Navigate to={prototypeSettingsAccountRouteTo()} replace />;
}

/**
 * Settings overlay — centered two-pane modal on wide screens, Vaul bottom sheet
 * on narrow. Routes under /prototype/settings/* mount this layout; the overlay
 * portals over the live shell while URLs remain the open/close trigger.
 */
export default function PrototypeSettingsLayout() {
  const { isMobileSidebar } = useProtoShell();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const placeParam = useRouterState({ select: (s) => (s.location.search as Record<string, unknown>)[PLACE_PARAM] });
  const here = HARVOUS_4 ? placeAt(pathname, placeParam) : null;
  const goTo = useGoToPlace();
  const isChildAccountsPage = pathname === prototypeHref('settings/child-accounts');
  const categoryPath = isChildAccountsPage ? prototypeHref('settings/family') : pathname;

  const closeSettings = useCallback(() => {
    // A pane can be mid-flight (an import run); tearing the modal down under it
    // would abandon work the user can't see from anywhere else. The header's close
    // button stays available as the deliberate way out.
    if (isSettingsCloseBlocked()) return;
    playSound('panel.close');
    const to = readSettingsOpenerPath();
    navigate({ to: to as '/', replace: true });
  }, [navigate]);

  const goToSettingsList = useCallback(() => {
    playSound('nav.drillOut');
    if (here?.inside && !isChildAccountsPage) {
      goTo.toPlace(here.place);
      return;
    }
    navigate({ to: isChildAccountsPage ? prototypeHref('settings/family') : prototypeSettingsRouteTo(), replace: true });
  }, [goTo, here, isChildAccountsPage, navigate]);

  useEffect(() => {
    prefetchSettingsCategoryChunks();
  }, []);

  useEffect(() => {
    if (isMobileSidebar) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isMobileSidebar, closeSettings]);

  const categories = useSettingsCategories();
  const activeCategory = categories.find((cat) => categoryPath === cat.route);
  const isSettingsSubpage = !isSettingsIndexPath(pathname) || Boolean(here);
  const sheetTitle = isChildAccountsPage ? 'Child notebooks' : ((here && !here.inside ? here.place.title : activeCategory?.title) ?? 'Settings');

  const categoryNav = (
    <nav className="proto-settings__nav proto-settings__nav--desktop" aria-label="Settings categories">
      <div className="proto-settings__nav-list">
        {HARVOUS_4
          ? PLACES.map((place) => {
              const active = here?.place.id === place.id;
              return (
                <button
                  key={place.id}
                  type="button"
                  className="proto-settings__nav-item"
                  data-active={active ? 'true' : 'false'}
                  data-group-start={place.id === 'help' ? 'true' : undefined}
                  aria-current={active ? (here?.inside ? 'location' : 'page') : undefined}
                  onClick={() => {
                    if (!active) playSound('nav.select');
                    goTo.toPlace(place);
                  }}
                >
                  <span className="proto-settings__nav-icon" aria-hidden>
                    <Icon name={place.icon} size={15} />
                  </span>
                  <span className="proto-settings__nav-title">{place.title}</span>
                </button>
              );
            })
          : categories.map((cat, i) => {
          const active = categoryPath === cat.route;
          // A small gap where one run ends and the next begins (settingsCategories `group`).
          const startsGroup = i > 0 && categories[i - 1]!.group !== cat.group;
          return (
            <button
              key={cat.key}
              type="button"
              className="proto-settings__nav-item"
              data-active={active ? 'true' : 'false'}
              data-group-start={startsGroup ? 'true' : undefined}
              aria-current={active ? (isChildAccountsPage ? 'location' : 'page') : undefined}
              onClick={() => {
                if (pathname !== cat.route) playSound('nav.select');
                navigate({ to: cat.route as '/settings/account', replace: true });
              }}
            >
              <span className="proto-settings__nav-icon" aria-hidden>
                <Icon name={cat.icon} size={15} />
              </span>
              <span className="proto-settings__nav-title">{cat.title}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );

  if (!isMobileSidebar) {
    if (typeof document === 'undefined') return null;

    return createPortal(
      <div className="proto-settings-modal-overlay proto-settings-modal-overlay--motion" role="presentation" onClick={closeSettings}>
        <div
          className={`proto-settings-modal proto-settings-modal--motion${HARVOUS_4 ? ' h4-settings' : ''}`}
          role="dialog"
          aria-label="Settings"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <header className="proto-settings-modal__header">
            <h2 className="proto-settings-modal__title">Settings</h2>
            <button
              type="button"
              className="proto-toolbar-icon-btn proto-settings-modal__close"
              aria-label="Close settings"
              onClick={closeSettings}
            >
              <Icon name="xmark" size={18} />
            </button>
          </header>
          <div className="proto-settings-modal__body">
            <div className="proto-settings">
              {categoryNav}
              <div className="proto-settings__detail">
                {PlaceBack ? (
                  <Suspense fallback={null}>
                    <PlaceBack place={here?.inside ? here.place : null} />
                  </Suspense>
                ) : null}
                <Outlet />
              </div>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <Drawer.Root
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeSettings();
      }}
    >
      <DrawerContent
        onOverlayClick={closeSettings}
        overlayClassName="proto-settings-sheet-overlay"
        className={`proto-settings-sheet${HARVOUS_4 ? ' h4-settings' : ''}`}
      >
        <header className="proto-settings-sheet__header">
          <div className="proto-settings-sheet__header-left">
            {isSettingsSubpage ? (
              <button
                type="button"
                className="proto-toolbar-icon-btn"
                aria-label={isChildAccountsPage ? 'Back to My Family' : 'Back to settings list'}
                onClick={goToSettingsList}
              >
                <Icon name="caret-left" size={20} />
              </button>
            ) : null}
          </div>
          <h2 className="proto-settings-sheet__title">{sheetTitle}</h2>
          <button
            type="button"
            className="proto-toolbar-icon-btn proto-settings-sheet__close"
            aria-label="Close settings"
            onClick={closeSettings}
          >
            <Icon name="xmark" size={18} />
          </button>
        </header>
        <div className="proto-settings-sheet__body">
          {PlaceBack ? (
            <Suspense fallback={null}>
              <PlaceBack place={null} />
            </Suspense>
          ) : null}
          <Outlet />
        </div>
      </DrawerContent>
    </Drawer.Root>
  );
}
