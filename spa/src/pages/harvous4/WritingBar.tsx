/**
 * The writing page's toolbar (canvas page 24, E): Aa, Passage, Note. Aa turns the same bar to styling,
 * and so does choosing words. The editor owns every command; this only draws and calls them.
 *
 * "Question" is drawn on the canvas too. What a question does is not decided, so it is not here.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import { detectScriptureReferences } from '@/utils/scripture-detector';
import { selectHomeCards } from '../../lib/church-services';
import { useChurchSermons } from '../../hooks/queries/useChurchSermons';
import { useVotdToday } from '../../hooks/queries/useVotdToday';
import './harvous-4.css';

export type WritingBarProps = {
  active: { bold: boolean; italic: boolean; bulletList: boolean; orderedList: boolean; headingLevel: number | null };
  /** Words are chosen, so the bar shows styling without being asked. */
  hasSelection: boolean;
  canUndo: boolean;
  /** What the editor offers for chosen words on a phone. */
  selectionActions?: ReactNode;
  onBold: () => void;
  onItalic: () => void;
  onHeading: () => void;
  onBullets: () => void;
  onNumbers: () => void;
  onUndo: () => void;
  /** Absent where a page cannot name other notes. */
  onNote?: () => void;
  /** The field is up, so the bar must stay although the page lost focus. */
  onPassageOpen: (open: boolean) => void;
  onPassage: (reference: string) => void;
};

/** The reference someone typed, when it is one: "rom 8 15" is not guessed at, "Romans 8:15" is taken. */
export function passageFrom(typed: string): string | null {
  return detectScriptureReferences(typed.trim())[0]?.reference ?? null;
}

function Tool({
  icon, label, active, word, onPress,
}: { icon?: IconName; label: string; active?: boolean; word?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      className={word ? 'h4-tool' : 'h4-tool h4-tool--icon'}
      aria-label={label}
      aria-pressed={active}
      /* Keeps the caret, and the phone's keyboard, where they are. */
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {icon ? <Icon name={icon} size={15} aria-hidden /> : null}
      {word ? <span>{label}</span> : null}
    </button>
  );
}

function PassageField({ onPick, onClose }: { onPick: (reference: string) => void; onClose: () => void }) {
  const field = useRef<HTMLInputElement | null>(null);
  const [typed, setTyped] = useState('');
  const [missed, setMissed] = useState(false);
  const sermons = useChurchSermons().data;
  const votd = useVotdToday().data;
  useEffect(() => field.current?.focus(), []);

  const near: { reference: string; why: string }[] = [];
  const offer = (reference: string | null | undefined, why: string) => {
    if (reference && passageFrom(reference) && !near.some((n) => n.reference === reference)) near.push({ reference, why });
  };
  if (sermons?.connected) {
    const cards = selectHomeCards(sermons.services, undefined, sermons.churchNow ?? null);
    for (const { service } of cards.contexts) offer(service.reference, 'Next time you meet');
    offer(cards.church?.reference, 'At your church');
  }
  offer(votd?.reference, 'Today’s passage');

  return (
    <form
      className="h4-passage-field"
      onSubmit={(event) => {
        event.preventDefault();
        const reference = passageFrom(typed);
        if (reference) onPick(reference);
        else setMissed(true);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      {typed ? null : (
        <ul>
          {near.slice(0, 3).map((n) => (
            <li key={n.reference}>
              <button type="button" className="h4-line" onClick={() => onPick(n.reference)}>
                <span className="h4-line__icon" aria-hidden>
                  <Icon name="book-open" size={15} />
                </span>
                <span className="h4-line__text">
                  <strong>{n.reference}</strong>
                  <span>{n.why}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {missed ? <p role="alert">Try a book, chapter and verse, like Romans 8:15.</p> : null}
      <div className="h4-passage-field__type">
        <input
          ref={field}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setMissed(false);
          }}
          placeholder="Any verse or chapter"
          aria-label="Any verse or chapter"
          autoComplete="off"
          enterKeyHint="done"
        />
        <button type="button" aria-label="Close" onClick={onClose}>
          <Icon name="xmark" size={14} aria-hidden />
        </button>
      </div>
    </form>
  );
}

export default function WritingBar(props: WritingBarProps) {
  const { active, hasSelection, onPassageOpen } = props;
  const [styling, setStyling] = useState(false);
  const [passage, setPassage] = useState(false);
  const showPassage = (open: boolean) => {
    setPassage(open);
    onPassageOpen(open);
  };

  if (passage) {
    return (
      <div className="h4-writing">
        <PassageField
          onClose={() => showPassage(false)}
          onPick={(reference) => {
            showPassage(false);
            props.onPassage(reference);
          }}
        />
      </div>
    );
  }

  const styles = styling || hasSelection;
  return (
    <div className="h4-writing">
      {props.canUndo ? (
        <div className="h4-tools">
          <Tool icon="arrow-rotate-left" label="Undo" onPress={props.onUndo} />
        </div>
      ) : null}
      <div className="h4-tools" role="toolbar" aria-label={styles ? 'Styling' : 'Writing'}>
        <button
          type="button"
          className="h4-tool h4-tool--aa"
          aria-label="Styling"
          aria-pressed={styles}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setStyling(!styling)}
        >
          Aa
        </button>
        {styles ? (
          <>
            <Tool word label="Heading" active={active.headingLevel === 2} onPress={props.onHeading} />
            <Tool icon="list" label="Bullets" active={active.bulletList} onPress={props.onBullets} />
            <Tool icon="list-ol" label="Numbers" active={active.orderedList} onPress={props.onNumbers} />
            <span className="h4-tools__rule" aria-hidden />
            <Tool icon="bold" label="Bold" active={active.bold} onPress={props.onBold} />
            <Tool icon="italic" label="Italic" active={active.italic} onPress={props.onItalic} />
            {props.selectionActions}
          </>
        ) : (
          <>
            <Tool word icon="book-open" label="Passage" onPress={() => showPassage(true)} />
            {props.onNote ? <Tool word icon="file-lines" label="Note" onPress={props.onNote} /> : null}
          </>
        )}
      </div>
    </div>
  );
}
