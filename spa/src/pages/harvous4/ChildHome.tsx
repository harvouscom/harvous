/**
 * A child's own home (canvas page 27, K-kid), to look at from `/?try=child`. The child and their pages
 * are made up, and what you write here goes when you leave. Children's real notebooks are their own app,
 * which this does not change.
 */
import { useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { ChildCover, TRY_CHILDREN, TRY_FAMILY } from './FamilyShelf';
import Layer from './Layer';
import { NotebookCover } from './Notebook';
import { Screen } from './Screen';
import { Board } from './Shelf';

const CHILD = TRY_CHILDREN[0];
type Page = { when: string; title: string; words: string };
const PAGES: Page[] = [
  { when: 'Yesterday', title: 'The sheep', words: 'The shepherd knows all of their names. I wonder how many sheep he had.' },
  { when: 'Tuesday', title: 'Being kind', words: 'I let Ruth go first. She was surprised.' },
  { when: 'Sunday', title: 'My question', words: 'Was David scared when he was little?' },
];
const FAMILY: Page[] = [
  { when: 'Mom, today', title: 'Psalm 23, together', words: 'Which part do you like best? Tell me at dinner.' },
];

const Pages = ({ pages }: { pages: Page[] }) => (
  <ul className="h4-child__pages">
    {pages.map((page) => (
      <li key={page.title + page.when}><small>{page.when}</small><h3>{page.title}</h3><p>{page.words}</p></li>
    ))}
  </ul>
);

function Book({ cover, title, line, onOpen }: { cover: ReactNode; title: string; line: string; onOpen: () => void }) {
  return (
    <button type="button" className="h4-standing" onClick={onOpen}>
      <span className="h4-standing__cover">{cover}</span>
      <span className="h4-standing__title">{title}</span>
      <span className="h4-standing__line">{line}</span>
    </button>
  );
}

export default function ChildHome() {
  const navigate = useNavigate();
  const [open, setOpen] = useState<'write' | 'mine' | 'family' | 'back' | null>(null);
  const [pages, setPages] = useState(PAGES);
  const [words, setWords] = useState('');
  const close = () => setOpen(null);
  const read = () => void navigate({ to: prototypeReadRouteTo(), params: { book: 'psalms', chapter: '23' } });
  const keep = () => {
    setPages([{ when: 'Today', title: 'Psalm 23', words: words.trim() }, ...pages]);
    setWords('');
    setOpen('mine');
  };
  return (
    <Screen>
      <header className="h4-bar">
        <nav className="h4-places" aria-label="Harvous">
          <span className="h4-places__here" aria-current="page" title="Home"><Icon name="house" size={18} /></span>
          <button type="button" onClick={read} aria-label="Bible" title="Bible"><Icon name="book-open" size={18} /></button>
          <button type="button" onClick={() => setOpen('write')} aria-label="Write" title="Write"><Icon name="pen-to-square" size={18} /></button>
        </nav>
        <div className="h4-bar__end">
          <button type="button" className="h4-pill" onClick={() => void navigate({ to: prototypeHomeRouteTo(), search: {} } as any)}>All done</button>
        </div>
      </header>
      <div className="h4-home h4-child">
        <div className="h4-home__today">
          <h1 className="h4-hello">Hi, {CHILD.displayName}.</h1>
          <p className="h4-child__line">Pick up where you left off.</p>
          <section className="h4-child__today" aria-label="Today">
            <h2>Today</h2>
            <p className="h4-child__verse">The LORD is my shepherd; I shall not want.</p>
            <small>Psalm 23:1</small>
            <div className="h4-child__do">
              <button type="button" className="h4-go" onClick={() => setOpen('write')}>Write a note</button>
              <button type="button" className="h4-pill" onClick={read}>Read</button>
            </div>
          </section>
          <div className="h4-child__back">
            <button type="button" className="h4-line" onClick={() => setOpen('back')}>
              <span className="h4-line__icon"><Icon name="arrow-rotate-left" size={15} aria-hidden /></span>
              <span className="h4-line__text"><strong>Look back</strong><span>Something you wrote</span></span>
              <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
            </button>
          </div>
        </div>
        <div className="h4-home__shelf h4-child__shelf">
          <Board columns={3}>
            <Book cover={<ChildCover child={CHILD} />} title="My notebook" line={`${pages.length} pages`} onOpen={() => setOpen('mine')} />
            <Book cover={<NotebookCover notebook={TRY_FAMILY} />} title="Our family" line="Mom wrote to you" onOpen={() => setOpen('family')} />
          </Board>
          <p className="h4-child__who"><Icon name="lock" size={12} aria-hidden /> Only you and Mom can see this notebook.</p>
        </div>
      </div>
      {open === 'write' ? (
        <Layer label="Write a note" onClose={close} foot={<button type="button" className="h4-go" disabled={!words.trim()} onClick={keep}>Keep it</button>}>
          <h2>Psalm 23</h2>
          <textarea
            className="h4-child__write" value={words} onChange={(event) => setWords(event.target.value)}
            placeholder="What do you want to remember?" aria-label="What do you want to remember?"
          />
        </Layer>
      ) : open === 'mine' ? (
        <Layer label="My notebook" onClose={close}><h2>My notebook</h2><Pages pages={pages} /></Layer>
      ) : open === 'family' ? (
        <Layer label="Our family" onClose={close}><h2>Our family</h2><Pages pages={FAMILY} /></Layer>
      ) : open === 'back' ? (
        <Layer label="Look back" onClose={close} foot={<button type="button" className="h4-go" onClick={close}>I remember</button>}>
          <h2>Do you remember?</h2><Pages pages={[PAGES[2]]} />
        </Layer>
      ) : null}
    </Screen>
  );
}
