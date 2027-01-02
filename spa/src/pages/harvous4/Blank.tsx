/**
 * A page with nothing on it yet. One big picture, a few large words and one thing to press, so an empty
 * page looks like the start of something and says plainly what it is for.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import { NotebookGlyph, paint } from './Notebook';
import type { Cover, Glyph } from './shelf';

export default function Blank({ cover = 'ink', glyph, icon, title, line, className = '', role, children }: {
  cover?: Cover;
  /** The notebook's own sign, or else an icon for what belongs here. */
  glyph?: Glyph;
  icon?: IconName;
  title: string;
  line?: string;
  className?: string;
  role?: 'status' | 'alert';
  children?: ReactNode;
}) {
  return (
    <div className={`h4-empty ${className}`.trim()} role={role}>
      <span className="h4-sticker" style={paint(cover)} aria-hidden>
        {glyph ? <NotebookGlyph glyph={glyph} /> : icon ? <Icon name={icon} size={38} /> : null}
      </span>
      <h2>{title}</h2>
      {line ? <p>{line}</p> : null}
      {children ? <div className="h4-empty__do">{children}</div> : null}
    </div>
  );
}
