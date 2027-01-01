/** What every Harvous 4 screen stands in: the ground, and the bar with the three places. */
import { useLayoutEffect, type ReactNode } from 'react';
import { useUser } from '@clerk/clerk-react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeSettingsRouteTo } from '@/lib/prototype-path';
import { resolveClerkProfileImageUrl } from '@/utils/clerk-profile-image';
import { useShellModeNav } from '../../hooks/useShellModeNav';
import './harvous-4.css';

const ROUTE_CLASS = 'harvous-4-home';
const shortcut = (name: string) => window.dispatchEvent(new CustomEvent(name));

export function Screen({ children }: { children: ReactNode }) {
  /* The screen brings its own bar, so the shell's steps aside while it is up. */
  useLayoutEffect(() => {
    document.documentElement.classList.add(ROUTE_CLASS);
    return () => document.documentElement.classList.remove(ROUTE_CLASS);
  }, []);
  return (
    <div className="h4">
      <div className="h4-scroll">{children}</div>
    </div>
  );
}

/** `onHome` is for a screen that is not Home, where the house leads back to it. */
export function TopBar({ onHome }: { onHome?: () => void }) {
  const navigate = useNavigate();
  const { user } = useUser();
  const { openReader } = useShellModeNav();
  const photo = resolveClerkProfileImageUrl(user);
  return (
    <header className="h4-bar">
      <nav className="h4-places" aria-label="Harvous">
        {onHome ? (
          <button type="button" className="h4-places__here" onClick={onHome} aria-label="Home" title="Home">
            <Icon name="house" size={16} />
          </button>
        ) : (
          <span className="h4-places__here" aria-current="page" title="Home">
            <Icon name="house" size={16} />
          </span>
        )}
        <button type="button" onClick={openReader} aria-label="Bible" title="Bible">
          <Icon name="book-open" size={16} />
        </button>
        <button type="button" onClick={() => shortcut('prototypeShortcutNewNote')} aria-label="Write" title="Write">
          <Icon name="pen-to-square" size={16} />
        </button>
      </nav>
      <div className="h4-bar__end">
        <button
          type="button"
          className="h4-search"
          onClick={() => shortcut('prototypeShortcutOpenCommandPalette')}
          aria-label="Search"
        >
          <Icon name="magnifying-glass" size={14} />
          <span>Search</span>
        </button>
        <button
          type="button"
          className="h4-you"
          aria-label="Settings"
          style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
          onClick={() => void navigate({ to: prototypeSettingsRouteTo() })}
        >
          {photo ? null : (user?.firstName?.trim() ?? '').charAt(0).toUpperCase() || '?'}
        </button>
      </div>
    </header>
  );
}
