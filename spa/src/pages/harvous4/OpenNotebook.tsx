/**
 * A notebook, open (canvas pages 2 and 20). On a phone its cover fills the screen and the page lies on
 * it. On a big screen it is two facing pages.
 */
import type { ReactNode } from 'react';
import Icon from '@/components/react/Icon';
import { NotebookGlyph, paint } from './Notebook';
import { Screen, TopBar } from './Screen';
import type { Cover, Glyph } from './shelf';

export type NotebookPage = { id: string; title: string; meta: string; face?: ReactNode; onOpen: () => void };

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
  onAll,
}: {
  title: string;
  pages: NotebookPage[];
  empty: string;
  /** Present when the notebook holds more than is listed. */
  onAll?: () => void;
}) {
  return (
    <>
      <h2 className="h4-leaf__title">{title}</h2>
      {pages.length ? (
        <ul className="h4-lines h4-lines--open">
          {pages.map((page) => (
            <li key={page.id}>
              <button type="button" className="h4-line" onClick={page.onOpen}>
                {page.face}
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
        <p className="h4-leaf__quiet">{empty}</p>
      )}
      {onAll ? (
        <button type="button" className="h4-pill" onClick={onAll}>
          All pages
        </button>
      ) : null}
    </>
  );
}
