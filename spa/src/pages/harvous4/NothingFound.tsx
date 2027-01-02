/** A search that finds nothing says what it looked for, and offers the next step (canvas RV-none). */
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo, prototypeReadRouteTo } from '@/lib/prototype-path';
import { bookSlug } from '@/utils/bible-book-chapters';
import { useProtoShell } from '../../layouts/proto-shell-context';
import Blank from './Blank';
import { bookSearched } from './nothing-found';
import './harvous-4.css';

export default function NothingFound({ query }: { query: string }) {
  const navigate = useNavigate();
  const { beginPrototypeComposeSession, closeLibraryPanel } = useProtoShell();
  const asked = query.trim();
  const book = bookSearched(asked);
  const write = () => {
    closeLibraryPanel();
    beginPrototypeComposeSession({ seed: { title: book ?? asked, contentHtml: '<p></p>' } });
    void navigate({ to: prototypeHomeRouteTo() });
  };
  const read = () => {
    closeLibraryPanel({ preserveHistory: true });
    void navigate({ to: prototypeReadRouteTo(), params: { book: bookSlug(book!), chapter: '1' }, search: {} });
  };
  return (
    <Blank
      className="h4-nothing" role="status" icon="magnifying-glass" title={`Nothing on ${book ?? `“${asked}”`} yet`}
      line={book ? 'You haven’t written about it or marked a verse in it.' : 'None of your pages or highlights say that.'}
    >
      <button type="button" className="h4-go" onClick={write}>Start a note</button>
      {book ? <button type="button" className="h4-pill" onClick={read}>Open {book}</button> : null}
    </Blank>
  );
}
