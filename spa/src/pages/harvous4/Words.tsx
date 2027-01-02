/** A verse with your marks on it. */
import type { BibleChapterVerse } from '../../hooks/queries/usePrototypeBibleChapter';
import { pieces, type VerseMarks } from './chapter';

export const mark = (accent: string | null) => (accent ? { background: `color-mix(in srgb, var(--study-dock-accent-${accent}) 38%, transparent)` } : undefined);

export default function Words({ verse, marks }: { verse: BibleChapterVerse; marks: VerseMarks }) {
  return (
    <span style={mark(marks.accent)} className={marks.accent ? 'h4-verse__marked' : undefined}>
      {marks.accent || !marks.excerpts.length
        ? verse.text
        : pieces(verse.text, marks.excerpts).map((piece, i) => <span key={i} style={mark(piece.accent)}>{piece.text}</span>)}
    </span>
  );
}
