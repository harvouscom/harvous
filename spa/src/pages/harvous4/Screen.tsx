/** What every Harvous 4 screen stands in: the ground, and the bar with the three places. */
import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { useUser } from '@clerk/clerk-react';
import Icon from '@/components/react/Icon';
import { resolveClerkProfileImageUrl } from '@/utils/clerk-profile-image';
import { useShellModeNav, type ShellMode } from '../../hooks/useShellModeNav';
import { isPrototypeSettingsPath } from '@/lib/prototype-path';
import { ROUTE_CLASS } from './route-class';
import { holdKeyboard } from './search-keyboard';
import AvatarPanel from './settings/AvatarPanel';
import './harvous-4.css';

const shortcut = (name: string) => window.dispatchEvent(new CustomEvent(name));

export function Screen({ children }: { children: ReactNode }) {
  /* The screen brings its own bar, so the shell's steps aside while it is up. */
  useLayoutEffect(() => {
    document.documentElement.classList.add(ROUTE_CLASS);
    return () => {
      // Settings opens over a picture of this screen, and puts the shell's bar back when it closes.
      if (!isPrototypeSettingsPath(window.location.pathname)) document.documentElement.classList.remove(ROUTE_CLASS);
    };
  }, []);
  return (
    <div className="h4">
      <div className="h4-scroll">{children}</div>
    </div>
  );
}

/** `here` is the place you are in. `onHome` is for a screen that is not Home, where the house leads back to it. */
export function TopBar({
  here = 'activity', onHome, onRead, onWrite, children,
}: {
  here?: ShellMode;
  onHome?: () => void;
  onRead?: () => void;
  onWrite?: () => void;
  children?: ReactNode;
}) {
  const [panel, setPanel] = useState(false);
  const closePanel = useCallback(() => setPanel(false), []);
  const { user } = useUser();
  const { openReader } = useShellModeNav();
  const at = (place: ShellMode) => (place === here ? 'h4-places__here' : undefined);
  const photo = resolveClerkProfileImageUrl(user);
  const letter = (user?.firstName?.trim() ?? '').charAt(0).toUpperCase() || '?';
  return (
    <header className="h4-bar">
      <nav className="h4-places" aria-label="Harvous">
        {onHome ? (
          <button type="button" className={at('activity')} onClick={onHome} aria-label="Home" title="Home">
            <Icon name="house" size={18} />
          </button>
        ) : (
          <span className="h4-places__here" aria-current="page" title="Home">
            <Icon name="house" size={18} />
          </span>
        )}
        <button type="button" className={at('reader')} onClick={onRead ?? openReader} aria-label="Bible" title="Bible">
          <Icon name="book-open" size={18} />
        </button>
        <button
          type="button"
          className={at('note')}
          onClick={onWrite ?? (() => shortcut('prototypeShortcutNewNote'))}
          aria-label="Write"
          title={here === 'note' ? 'New note' : 'Write'}
        >
          <Icon name="pen-to-square" size={18} />
        </button>
      </nav>
      <div className="h4-bar__end">
        {children}
        <button
          type="button"
          className="h4-search"
          onClick={() => {
            holdKeyboard();
            shortcut('prototypeShortcutOpenCommandPalette');
          }}
          aria-label="Search"
        >
          <Icon name="magnifying-glass" size={15} />
          <span>Search</span>
        </button>
        <AvatarPanel open={panel} onClose={closePanel} photo={photo} letter={letter}>
          <button
            type="button"
            className="h4-you"
            aria-label="You and settings"
            aria-haspopup="dialog"
            aria-expanded={panel}
            style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
            onClick={() => setPanel((open) => !open)}
          >
            {photo ? null : letter}
          </button>
        </AvatarPanel>
      </div>
    </header>
  );
}
