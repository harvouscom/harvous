/**
 * A notebook, open (canvas pages 2 and 20). On a phone its cover fills the screen and the page lies on
 * it. On a big screen it is two facing pages.
 */
import type { ReactNode } from 'react';
import Icon from '@/components/react/Icon';
import { NotebookGlyph, paint } from './Notebook';
import { Screen, TopBar } from './Screen';
import type { Cover, Glyph } from './shelf';

export type NotebookPage = {
  id: string; title: string; meta: string; face?: ReactNode; onOpen: () => void;
  /** A page that is planned but not written yet, by its number. */
  waiting?: number;
};

/** The start of a page, as it was written. What runs past the bottom fades away. */
export function PageWords({ lines, onOpen, label }: { lines: string[]; onOpen: () => void; label: string }) {
  if (!lines.length) return null;
  return (
    <button type="button" className="h4-words" onClick={onOpen} aria-label={label}>
      {lines.map((line, i) => <span key={i}>{line}</span>)}
    </button>
  );
}

export default function OpenNotebook({
  title,
  cover,
  glyph,
  people,
  onHome,
  more,
  left,
  right,
}: {
  title: string;
  cover: Cover;
  glyph: Glyph;
  /** Who it is with, and the way to invite someone. */
  people?: ReactNode;
  onHome: () => void;
  /** The three dots, when there is something behind them. */
  more?: { label: string; onOpen: () => void };
  left: ReactNode;
  right: ReactNode;
}) {
  return (
    <Screen>
      <div className="h4-open" style={paint(cover)}>
        <TopBar onHome={onHome} />
        <article className="h4-nb">
          <header className="h4-nb__band">
            <div className="h4-nb__name">
              <h1>{title}</h1>
              <NotebookGlyph glyph={glyph} />
            </div>
            {people ? <div className="h4-nb__people">{people}</div> : null}
            {more ? (
              <button type="button" className="h4-nb__more" onClick={more.onOpen} aria-label={more.label} title={more.label}>
                <Icon name="ellipsis" size={17} />
              </button>
            ) : null}
          </header>
          <div className="h4-leaves">
            <section className="h4-leaf">{left}</section>
            <section className="h4-leaf h4-leaf--right">{right}</section>
          </div>
        </article>
      </div>
    </Screen>
  );
}

export function PageList({
  title,
  pages,
  empty,
  wait,
  onNew,
  onAll,
}: {
  title: string;
  pages: NotebookPage[];
  /** What will stand here, said over the outline of the first pages. */
  empty: string;
  /** Said instead while the pages are on their way, or did not come. */
  wait?: string;
  onNew?: () => void;
  /** Present when the notebook holds more than is listed. */
  onAll?: () => void;
}) {
  if (!pages.length && !wait) {
    return (
      <div className="h4-unwritten">
        <h2 className="h4-leaf__title">{title}</h2>
        <p className="h4-leaf__quiet">{empty}</p>
        <div aria-hidden>{[0, 1, 2].map((i) => <span key={i}><i /><b /></span>)}</div>
      </div>
    );
  }
  return (
    <>
      <h2 className="h4-leaf__title">{title}</h2>
      {pages.length ? (
        <ul className="h4-lines h4-lines--open">
          {onNew ? (
            <li>
              <button type="button" className="h4-line" onClick={onNew}>
                <span className="h4-mini h4-mini--new" aria-hidden><Icon name="plus" size={14} /></span>
                <span className="h4-line__text"><strong>New page</strong></span>
              </button>
            </li>
          ) : null}
          {pages.map((page) => (
            <li key={page.id}>
              <button type="button" className="h4-line" onClick={page.onOpen}>
                {page.face ?? <span className={`h4-mini${page.waiting ? ' h4-mini--new' : ''}`} aria-hidden>{page.waiting ?? null}</span>}
                <span className="h4-line__text">
                  <strong>{page.title}</strong>
                  {page.meta ? <span>{page.meta}</span> : null}
                </span>
                <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="h4-leaf__quiet">{wait}</p>
      )}
      {onAll ? (
        <button type="button" className="h4-pill" onClick={onAll}>
          All pages
        </button>
      ) : null}
    </>
  );
}
