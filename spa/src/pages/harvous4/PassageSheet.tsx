/**
 * Pressing a passage on a page (canvas R-b): its words, what you marked in it, and the way into your Bible.
 * Changing the passage or its color is still the card people know, one press further.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug } from '@/utils/bible-book-chapters';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { usePrototypeBibleChapter } from '../../hooks/queries/usePrototypeBibleChapter';
import { usePrototypeChapterHighlights } from '../../hooks/queries/usePrototypeChapterHighlights';
import { usePrototypeChapterNotes } from '../../hooks/queries/usePrototypeChapterNotes';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { marksByVerse, setChapterView, whatYouMarked } from './chapter';
import { readPassage, type Passage } from './facing';
import Layer from './Layer';
import { shown } from './starters';
import Words from './Words';

const PILL = '.proto-editor-paper .ProseMirror .scripture-pill';
const NOTHING = { accent: null, excerpts: [], notes: [] };
type Pressed = { passage: Passage; translation: string; pill: HTMLElement };

function Sheet({ passage, translation, onClose, onChange }: {
  passage: Passage; translation: string; onClose: () => void; onChange?: () => void;
}) {
  const navigate = useNavigate();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const { book, chapter, from, to } = passage;
  const text = usePrototypeBibleChapter(book, chapter, translation);
  const highlights = usePrototypeChapterHighlights(book, chapter, translation).data;
  const anchors = usePrototypeChapterNotes(book, chapter, homeSpaceId).data;
  const all = useMemo(() => text.data?.verses ?? [], [text.data]);
  const last = all.length ? all[all.length - 1].number : 176;
  const marks = useMemo(() => marksByVerse(highlights ?? [], anchors ?? [], last), [highlights, anchors, last]);
  const verses = all.filter((verse) => verse.number >= from && verse.number <= to);
  const yours = whatYouMarked(marks, from, to);
  const open = () => {
    onClose();
    void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(book), chapter: String(chapter) }, search: { v: String(from) } });
  };
  return (
    <Layer
      label={shown(passage.reference)} onClose={onClose} width={480}
      foot={
        <>
          <button type="button" className="h4-go" onClick={open}>Open in Bible</button>
          {onChange ? <button type="button" className="h4-pill" onClick={onChange}>Change or mark</button> : null}
        </>
      }
    >
      <div className="h4-layer__head">
        <h2>{shown(passage.reference)}</h2>
        <span className="h4-pressed__bible">{translation}</span>
      </div>
      <div className="h4-pressed" aria-busy={text.isPending}>
        {verses.length ? (
          <p className="h4-verse">
            {verses.map((verse) => (
              <span key={verse.number}>
                {verses.length > 1 ? <sup>{verse.number}</sup> : null}
                <Words verse={verse} marks={marks.get(verse.number) ?? NOTHING} />{' '}
              </span>
            ))}
          </p>
        ) : text.isPending ? null : (
          <p className="h4-pressed__quiet">These words did not load. They may not be in the {translation}.</p>
        )}
      </div>
      {yours ? (
        <button type="button" className="h4-line" onClick={() => { setChapterView('yours'); open(); }}>
          <span className="h4-line__icon"><Icon name="bookmark" size={14} aria-hidden /></span>
          <span className="h4-line__text"><strong>What you marked</strong><span>{yours}</span></span>
          <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
        </button>
      ) : null}
    </Layer>
  );
}

export default function PassageSheet({ canChange }: { canChange: boolean }) {
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const through = useRef(false);

  // The editor answers presses on its own wrapper, so this has to hear them first.
  useEffect(() => {
    const press = (event: MouseEvent) => {
      if (through.current || !(event.target instanceof Element)) return;
      const pill = event.target.closest<HTMLElement>(PILL);
      const passage = readPassage(pill?.getAttribute('data-scripture-reference'));
      if (!pill || !passage) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      (document.activeElement as HTMLElement | null)?.blur?.();
      const translation = pill.getAttribute('data-scripture-translation') || getEffectiveDefaultTranslation();
      setPressed({ passage, translation: translation.toUpperCase(), pill });
    };
    // A finger is answered at its start and end there. Without the start, it waits for the click.
    const touch = (event: TouchEvent) => {
      if (event.target instanceof Element && event.target.closest(PILL)) event.stopImmediatePropagation();
    };
    document.addEventListener('click', press, true);
    document.addEventListener('touchstart', touch, { capture: true, passive: true });
    return () => {
      document.removeEventListener('click', press, true);
      document.removeEventListener('touchstart', touch, { capture: true });
    };
  }, []);

  if (!pressed) return null;
  const change = () => {
    const { pill } = pressed;
    setPressed(null);
    // Once the sheet has gone, the same press goes on to the editor.
    window.setTimeout(() => {
      const box = pill.getClientRects()[0];
      if (!box) return;
      through.current = true;
      pill.dispatchEvent(new MouseEvent('click', {
        bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
      }));
      through.current = false;
    }, 320);
  };
  return <Sheet passage={pressed.passage} translation={pressed.translation} onClose={() => setPressed(null)} onChange={canChange ? change : undefined} />;
}
