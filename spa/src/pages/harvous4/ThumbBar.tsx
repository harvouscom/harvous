/**
 * Writing on top of something you are reading, on a phone (Derek, 2027-01-01, canvas page 30, C: "the
 * added sheet layer is more obvious to what you are doing"). A bar at your thumb; a tap opens a small
 * box above the keyboard, and pulling it up gives a whole page. What you typed stays until it is kept.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon from '@/components/react/Icon';
import './harvous-4.css';

/** How much of the window the keyboard covers, so the box sits on it and never under it. */
function useKeyboard(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const measure = () => setHeight(Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)));
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
  return height;
}

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
export function useKeptDraft(key: string) {
  const [text, setText] = useState(() => read(key));
  const change = (next: string) => {
    setText(next);
    try {
      if (next) window.localStorage.setItem(key, next);
      else window.localStorage.removeItem(key);
    } catch {
      /* it stays on the screen */
    }
  };
  return [text, change] as const;
}

export default function ThumbBar({
  ask, face, audience, text, onText, busy, onKeep, onWhole, kept,
}: {
  ask: string;
  face: ReactNode;
  /** Who will be able to read it: "Only you can see this". */
  audience: string;
  text: string;
  onText: (text: string) => void;
  busy: boolean;
  onKeep: () => void;
  /** Pulled up: the same words on a whole page. */
  onWhole?: () => void;
  /** Once it is kept the bar shows its first words, and opens it. */
  kept?: { text: string; onOpen: () => void } | null;
}) {
  const [open, setOpen] = useState(false);
  const keyboard = useKeyboard();
  const from = useRef<number | null>(null);
  const moved = (y: number) => {
    if (from.current === null) return;
    const by = y - from.current;
    if (by < -40 && onWhole) {
      from.current = null;
      onWhole();
    } else if (by > 40) {
      from.current = null;
      setOpen(false);
    }
  };

  if (kept || !open) {
    return (
      <div className="h4-thumb">
        <button type="button" className="h4-thumb__bar" onClick={() => (kept ? kept.onOpen() : setOpen(true))}>
          {face}
          <span className={`h4-thumb__words${kept || text ? ' h4-thumb__said' : ''}`}>{kept?.text || text || ask}</span>
          {kept ? <Icon name="caret-right" size={12} aria-hidden /> : null}
        </button>
      </div>
    );
  }
  return (
    <div className="h4-thumb" style={{ bottom: keyboard }}>
      <form
        className="h4-thumb__box"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) onKeep();
        }}
      >
        <button
          type="button"
          className="h4-thumb__grip"
          aria-label={onWhole ? 'Write on a whole page' : 'Close'}
          onClick={() => (onWhole ? onWhole() : setOpen(false))}
          onPointerDown={(event) => {
            from.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => moved(event.clientY)}
          onPointerUp={() => { from.current = null; }}
        >
          <span aria-hidden />
        </button>
        <div className="h4-thumb__write">
          {face}
          <textarea
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            rows={Math.min(5, Math.max(1, text.split('\n').length + Math.floor(text.length / 38)))}
            value={text}
            placeholder={ask}
            aria-label={ask}
            onChange={(event) => onText(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
            onBlur={() => !text.trim() && setOpen(false)}
          />
        </div>
        <div className="h4-thumb__foot">
          <span>{audience}</span>
          <button type="submit" className="h4-go" disabled={!text.trim() || busy} onPointerDown={(event) => event.preventDefault()}>
            Keep this
          </button>
        </div>
      </form>
    </div>
  );
}
