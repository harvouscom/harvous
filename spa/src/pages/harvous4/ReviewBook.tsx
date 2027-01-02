/**
 * Review beside your page (canvas page 30, R-O-rev2): the question on the left, and once it is answered
 * your own page on the right. The questions, the marking and the schedule are the Review card's own;
 * this lays that card on the left page while you are on Home.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeNoteRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug } from '@/utils/bible-book-chapters';
import { useReviewSession, type ReviewItemView } from '../../hooks/queries/useReview';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { noteParamSlug } from '../prototype/proto-route-slugs';
import { readPassage } from './facing';
import Blank from './Blank';
import { Before } from './FacingPage';
import { paint } from './Notebook';
import { Screen, TopBar } from './Screen';
import { shown } from './starters';

const CLASS = 'harvous-4-review';

function Answered({ item }: { item: ReviewItemView }) {
  const navigate = useNavigate();
  const passage = readPassage(item.scriptureReference);
  const note = item.noteId;
  return (
    <>
      <p className="h4-facing__label">{passage ? shown(passage.reference) : 'From your page'}</p>
      {note ? <h2>{item.noteTitle || 'Your page'}</h2> : null}
      {passage ? <Before noteId={note} reference={passage.reference} /> : null}
      <div className="h4-two__keep h4-two__keep--row">
        {note ? (
          <button type="button" className="h4-pill" onClick={() => void navigate({ to: prototypeNoteRouteTo(), params: { noteId: noteParamSlug(note) } })}>
            Open your page
          </button>
        ) : null}
        {passage ? (
          <button
            type="button" className="h4-pill"
            onClick={() => void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(passage.book), chapter: String(passage.chapter) }, search: { v: String(passage.from) } })}
          >
            Read it
          </button>
        ) : null}
      </div>
    </>
  );
}

export default function ReviewBook() {
  const { reviewDock, closeReviewDock, setReviewDockExpanded } = useProtoShell();
  const session = useReviewSession({ enabled: true }).data?.items ?? [];
  const answered = Boolean(reviewDock?.lastResult);
  const asking = session.find((item) => item.id === reviewDock?.itemId) ?? session[0] ?? null;
  /* An answered question leaves the queue at once, so the page remembers which one it was. */
  const about = useRef<ReviewItemView | null>(null);
  if (!answered) about.current = asking;

  /* Here the card is a page, so it is always open. */
  const expanded = reviewDock?.expanded;
  useEffect(() => {
    if (expanded === false) setReviewDockExpanded(true);
  }, [expanded, setReviewDockExpanded]);

  const left = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const place = () => {
      const box = left.current?.getBoundingClientRect();
      if (!box) return;
      root.style.setProperty('--h4-review-x', `${box.left}px`);
      root.style.setProperty('--h4-review-y', `${box.top}px`);
      root.style.setProperty('--h4-review-w', `${box.width}px`);
    };
    root.classList.add(CLASS);
    place();
    const watch = new ResizeObserver(place);
    if (left.current) watch.observe(left.current);
    window.addEventListener('resize', place);
    return () => {
      root.classList.remove(CLASS);
      watch.disconnect();
      window.removeEventListener('resize', place);
    };
  }, []);

  return (
    <Screen>
      <TopBar onHome={closeReviewDock} />
      <div className="h4-two h4-bible">
        <section className="h4-two__half" style={paint('blue')} aria-label="Review">
          <p className="h4-two__name"><Icon name="circle-check" size={15} aria-hidden /> <span>Review</span></p>
          <div className="h4-two__page h4-review__page" ref={left} />
        </section>
        <section className="h4-two__half h4-two__half--yours" style={paint('blue')} aria-label="Your page">
          <p className="h4-two__name" />
          <div className="h4-two__page">
            {answered && about.current ? (
              <Answered key={about.current.id} item={about.current} />
            ) : (
              <Blank cover="blue" icon="circle-check" title="Answer first" line="Then your own page opens here." />
            )}
          </div>
        </section>
      </div>
    </Screen>
  );
}
