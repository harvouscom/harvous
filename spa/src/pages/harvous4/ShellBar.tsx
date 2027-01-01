/**
 * Home's bar, over the pages that are not a Harvous 4 screen of their own: the Bible, a note.
 * What can be done with a note sits on its cover (canvas page 16), not in the bar.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isPrototypeSettingsPath } from '@/lib/prototype-path';
import type { ShellMode } from '../../hooks/useShellModeNav';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { TopBar } from './Screen';
import { setPageHistory, usePageToolsHost } from './page-tools';

const ROUTE_CLASS = 'harvous-4-shell';

export default function ShellBar({
  mode, pathname, onHome, onRead, onWrite, onHistory, pageTools, children,
}: {
  mode: ShellMode;
  pathname: string;
  /** Leaves what is open; going Home also leaves the notebook it was in. */
  onHome: () => void;
  onRead: () => void;
  onWrite: () => void;
  /** Opens the page's older versions, where it can have any. */
  onHistory: (() => void) | null;
  pageTools: ReactNode;
  children?: ReactNode;
}) {
  useLayoutEffect(() => {
    document.documentElement.classList.add(ROUTE_CLASS);
    return () => document.documentElement.classList.remove(ROUTE_CLASS);
  }, []);
  useEffect(() => {
    setPageHistory(onHistory);
    return () => setPageHistory(null);
  }, [onHistory]);
  const switchToSpace = useSwitchToSpace();
  const host = usePageToolsHost();
  // Settings opens over where you were, so the bar behind it keeps saying so.
  const here = useRef(mode);
  if (!isPrototypeSettingsPath(pathname)) here.current = mode;
  return (
    <div className="h4-shell-bar">
      <TopBar
        here={here.current}
        onHome={() => {
          onHome();
          switchToSpace(null);
        }}
        onRead={onRead}
        onWrite={onWrite}
      >
        {children}
      </TopBar>
      {host ? createPortal(pageTools, host) : null}
    </div>
  );
}
