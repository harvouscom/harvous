/**
 * Today is a page, with the days before it behind it (Derek, 2026-12-31, canvas page 10, C).
 *
 * It holds the next time your people meet, today's passage and at most four lines. A day you turn
 * back to shows what that day held.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import type { StudyFeedDay, StudyFeedItem } from '@/utils/study-feed-items';
import { verseHtmlToPeekText } from '@/utils/verse-peek';
import type { VotdToday } from '../../lib/votd-today';
import type { SpaceNoteRow } from '../../hooks/queries/useSpace';
import { dailyPassageShowsCard } from '../prototype/PrototypeDailyPassageCard';
import PrototypeStudyFeedPart from '../prototype/PrototypeStudyFeedPart';
import { useDailyPassageActions } from '../prototype/use-daily-passage-actions';
import { paint } from './Notebook';
import type { Cover } from './shelf';

export type TodayLine = {
  id: string;
  icon?: IconName;
  /** Shown in place of the icon: how far through Review you are. */
  ring?: { left: number; done: number };
  title: string;
  meta: string;
  onOpen: () => void;
};

export type TodayGathering = { cover: Cover; when: string; passage: string; written: boolean; onWrite: () => void };

function Line({ line }: { line: TodayLine }) {
  return (
    <li>
      <button type="button" className="h4-line" onClick={line.onOpen}>
        {line.ring ? (
          <span className="h4-line__ring" aria-hidden>
            <svg width={36} height={36} viewBox="0 0 36 36">
              <circle cx={18} cy={18} r={16} className="h4-line__ring-track" />
              {line.ring.done > 0 ? (
                <circle
                  cx={18}
                  cy={18}
                  r={16}
                  pathLength={1}
                  strokeDasharray={`${line.ring.done} 1`}
                  transform="rotate(-90 18 18)"
                  className="h4-line__ring-done"
                />
              ) : null}
            </svg>
            <span>{line.ring.left}</span>
          </span>
        ) : (
          <span className="h4-line__icon" aria-hidden>
            <Icon name={line.icon ?? 'book-open'} size={15} />
          </span>
        )}
        <span className="h4-line__text">
          <strong>{line.title}</strong>
          <span>{line.meta}</span>
        </span>
        <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
      </button>
    </li>
  );
}

function Passage({ votd, homeSpaceId, notes }: { votd: VotdToday; homeSpaceId: string | null; notes: SpaceNoteRow[] }) {
  const { hidden, openInReader } = useDailyPassageActions({ homeSpaceId, notes, votd });
  if (hidden || !dailyPassageShowsCard(votd)) return null;
  return (
    <button type="button" className="h4-passage" onClick={openInReader}>
      <span className="h4-passage__words">{verseHtmlToPeekText(votd.textHtml ?? '')}</span>
      <span className="h4-passage__ref">{votd.reference}, today’s passage</span>
    </button>
  );
}

export default function Today({
  day,
  behind,
  isToday,
  onTurn,
  onToday,
  endEdge,
  gathering,
  votd,
  homeSpaceId,
  notes,
  lines,
  firstLine = null,
  onOpenMoment,
}: {
  day: StudyFeedDay;
  /** The two days behind this one, nearest first. */
  behind: StudyFeedDay[];
  isToday: boolean;
  /** Turn back this many days. */
  onTurn: (days: number) => void;
  onToday: () => void;
  /** What stands behind the oldest day there is. */
  endEdge: ReactNode;
  gathering: TodayGathering | null;
  votd: VotdToday | null;
  homeSpaceId: string | null;
  notes: SpaceNoteRow[];
  lines: TodayLine[];
  /** On the first day, the place to write, in the page itself. */
  firstLine?: ReactNode;
  onOpenMoment: (item: StudyFeedItem) => void;
}) {
  return (
    <section className="h4-today" aria-label={day.label}>
      {behind.length === 0 ? endEdge : null}
      {[...behind].reverse().map((past, i) => {
        const back = behind.length - i;
        return (
          <button
            key={past.dayKey}
            type="button"
            className={`h4-today__edge h4-today__edge--${back}`}
            onClick={() => onTurn(back)}
            aria-label={`Back to ${past.label}`}
          >
            {past.label}
          </button>
        );
      })}
      <article className="h4-page">
        <header className="h4-page__head">
          <h2>{day.label}</h2>
          {isToday ? (
            <p>{new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</p>
          ) : (
            <button type="button" className="h4-page__back" onClick={onToday}>
              Today
            </button>
          )}
        </header>
        {isToday ? (
          <>
            {gathering ? (
              <div className="h4-gathering" style={paint(gathering.cover)}>
                <div>
                  <p>{gathering.when}</p>
                  <h3>{gathering.passage}</h3>
                </div>
                <button type="button" onClick={gathering.onWrite}>
                  {gathering.written ? 'Open yours' : 'Add yours'}
                </button>
              </div>
            ) : null}
            {votd ? <Passage votd={votd} homeSpaceId={homeSpaceId} notes={notes} /> : null}
            {firstLine}
            {lines.length ? (
              <ul className="h4-lines">
                {lines.map((line) => (
                  <Line key={line.id} line={line} />
                ))}
              </ul>
            ) : null}
            {!gathering && !votd && !firstLine && lines.length === 0 ? (
              <p className="h4-page__quiet">Nothing waiting. Open a notebook and write.</p>
            ) : null}
          </>
        ) : day.isEmpty ? (
          <p className="h4-page__quiet">A rest day.</p>
        ) : (
          <div className="h4-page__day">
            {day.parts.map((part) => (
              <PrototypeStudyFeedPart key={part.part} group={part} onOpen={onOpenMoment} />
            ))}
          </div>
        )}
      </article>
    </section>
  );
}
