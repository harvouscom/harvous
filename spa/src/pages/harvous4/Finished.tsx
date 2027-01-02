/**
 * Finished notebooks (canvas page 14): up to five lie in a pile under the shelf, more stand in a row,
 * and the library keeps them all, a shelf for each year. Pressing a spine turns it to face you, and
 * only the cover that faces you opens.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/react/Icon';
import { useProtoShell } from '../../layouts/proto-shell-context';
import Blank from './Blank';
import Layer from './Layer';
import { NotebookCover, NotebookGlyph, NotebookSpine, paint } from './Notebook';
import { Screen, TopBar } from './Screen';
import { Board } from './Shelf';
import { byYear, finishedIn, finishedLine, PILE, type Done, useFinishing } from './finished';
import { spineWidth, usualPages, type Notebook } from './shelf';

type Open = (notebook: Notebook) => void;

function Row({ items, usual, facing, onFace, onOpen }: {
  items: Done[]; usual: number; facing: string | null; onFace: (id: string) => void; onOpen: (one: Done) => void;
}) {
  return (
    <Board loose>
      {items.map((one) => {
        const { notebook } = one;
        return notebook.id === facing ? (
          <button key={notebook.id} type="button" className="h4-facing-you" aria-label={`Open ${notebook.title}`} onClick={() => onOpen(one)}>
            <NotebookCover notebook={notebook} />
          </button>
        ) : (
          <NotebookSpine key={notebook.id} notebook={notebook} width={spineWidth(notebook.pages, usual)} onOpen={() => onFace(notebook.id)} />
        );
      })}
    </Board>
  );
}

function About({ one }: { one: Done }) {
  const { notebook, at } = one;
  const pages = notebook.pages;
  return (
    <>
      <div className="h4-about" style={paint(notebook.cover)}>
        <span><strong>{notebook.title}</strong><span>{finishedIn(at)}</span></span>
        <NotebookGlyph glyph={notebook.glyph} />
      </div>
      <ul className="h4-rows">
        <li className="h4-rows__still">
          <span className="h4-rows__tile"><Icon name={notebook.who.kind === 'you' ? 'lock' : 'user-group'} size={15} aria-hidden /></span>
          <span className="h4-rows__text"><strong>{notebook.who.label}</strong><span>{notebook.who.kind === 'you' ? 'Nobody else can see it' : 'Who it was with'}</span></span>
        </li>
        {pages !== null ? (
          <li className="h4-rows__still">
            <span className="h4-rows__tile"><Icon name="pen-to-square" size={15} aria-hidden /></span>
            <span className="h4-rows__text"><strong>{pages === 1 ? '1 page' : `${pages} pages`}</strong><span>All still here</span></span>
          </li>
        ) : null}
      </ul>
    </>
  );
}

function Choices({ one, onOpen, onClose }: { one: Done; onOpen: Open; onClose?: () => void }) {
  const { studyAgain } = useFinishing();
  return (
    <>
      <button type="button" className="h4-go" onClick={() => onOpen(one.notebook)}>Open</button>
      <button type="button" className="h4-pill" onClick={() => { onClose?.(); void studyAgain(one.notebook.id, one.notebook.title); }}>Study again</button>
    </>
  );
}

function Sheet({ one, onOpen, onClose }: { one: Done; onOpen: Open; onClose: () => void }) {
  /* The press that opens the sheet also lands on what is behind it, and would close it at once. */
  const [since] = useState(() => performance.now());
  const close = () => {
    if (performance.now() - since > 400) onClose();
  };
  return (
    <Layer label={one.notebook.title} onClose={close} width={420} foot={<Choices one={one} onOpen={onOpen} onClose={onClose} />}>
      <About one={one} />
    </Layer>
  );
}

/** Under the shelf on Home. */
export function FinishedShelf({ done, onOpen, onAll }: { done: Done[]; onOpen: Open; onAll: () => void }) {
  const [facing, setFacing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Done | null>(null);
  if (!done.length) return null;
  const usual = usualPages(done.map((one) => one.notebook));
  return (
    <section className="h4-finished" aria-label="Finished">
      <header className="h4-finished__head">
        <h2 className="h4-shelf__heading">Finished</h2>
        <button type="button" className="h4-finished__all" onClick={onAll}>{done.length > PILE ? 'See all' : finishedLine(done)}</button>
      </header>
      {done.length <= PILE ? (
        <Board columns={1}>
          <span className="h4-pile">
            {done.map((one, i) => (
              <button
                key={one.notebook.id} type="button" className="h4-pile__book" onClick={() => setSheet(one)}
                style={{ ...paint(one.notebook.cover), width: `${92 - ((i * 5) % 11)}%`, height: Math.round(spineWidth(one.notebook.pages, usual) * 1.45) }}
              >
                <span>{one.notebook.title}</span>
                <NotebookGlyph glyph={one.notebook.glyph} />
              </button>
            ))}
          </span>
        </Board>
      ) : (
        <Row items={done.slice(0, 24)} usual={usual} facing={facing ?? done[0].notebook.id} onFace={setFacing} onOpen={setSheet} />
      )}
      {sheet ? <Sheet one={sheet} onOpen={onOpen} onClose={() => setSheet(null)} /> : null}
    </section>
  );
}

export default function Library({ done, onOpen, onHome }: { done: Done[]; onOpen: Open; onHome: () => void }) {
  const { isMobileSidebar: phone } = useProtoShell();
  const [facing, setFacing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Done | null>(null);
  const years = byYear(done);
  const usual = usualPages(done.map((one) => one.notebook));
  const current = done.find((one) => one.notebook.id === facing) ?? done[0];
  const shelves = useRef<HTMLDivElement>(null);
  useEffect(() => {
    shelves.current?.querySelector('.h4-facing-you')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [facing]);
  const go = (year: number) => shelves.current?.querySelector(`[data-year="${year}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  return (
    <Screen>
      <TopBar onHome={onHome} />
      <div className="h4-library">
        <header className="h4-library__head">
          <h1>Finished</h1>
          <p>{done.length ? finishedLine(done) : null}</p>
        </header>
        {current ? (
          <>
            <div className="h4-library__shelves" ref={shelves}>
              {years.map(({ year, items }) => (
                <section key={year} className="h4-year" data-year={year}>
                  <h2 className="h4-year__label"><strong>{year}</strong><span>{items.length === 1 ? '1 notebook' : `${items.length} notebooks`}</span></h2>
                  <Row
                    items={items} usual={usual} facing={facing ?? (phone ? null : current.notebook.id)} onFace={setFacing}
                    onOpen={(one) => (phone ? setSheet(one) : onOpen(one.notebook))}
                  />
                </section>
              ))}
            </div>
            {phone ? (
              years.length > 3 ? (
                <nav className="h4-library__years" aria-label="Years">
                  {years.map(({ year }) => <button key={year} type="button" onClick={() => go(year)}>’{String(year).slice(2)}</button>)}
                </nav>
              ) : null
            ) : (
              <aside className="h4-library__card" aria-label={current.notebook.title}>
                <About one={current} />
                <div className="h4-library__do"><Choices one={current} onOpen={onOpen} /></div>
              </aside>
            )}
          </>
        ) : (
          <Blank
            cover="green" icon="circle-check" title="Nothing finished yet"
            line="When a study is done, choose Finish behind its three dots. It moves here with every page in it."
          />
        )}
      </div>
      {sheet ? <Sheet one={sheet} onOpen={onOpen} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}
