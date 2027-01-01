/** What opens beside the email while writing: header pictures, Discover, and a passage. */
import { useState, type FormEvent, type ReactNode } from 'react';
import { EMAIL_PICTURES } from '@/data/email-pictures';
import { DISCOVER_CATEGORIES } from '@/data/discover-categories';
import { api } from '../../../../spa/src/lib/api';
import { useDiscoverListings, type DiscoverListing } from '../../../../spa/src/hooks/queries/useDiscoverListings';

const SECONDARY = 'proto-settings-btn proto-settings-btn--secondary';

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="admin-emails__panel" role="dialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="admin-emails__row">
        <h2 className="pds-title">{title}</h2>
        <button type="button" className={SECONDARY} onClick={onClose}>Done</button>
      </div>
      {children}
    </aside>
  );
}

export function PicturePanel({ picture, onPick, onClose }: { picture: string; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Panel title="Header picture" onClose={onClose}>
      <div className="admin-emails__pictures">
        {EMAIL_PICTURES.map(({ id, name }) => (
          <button key={id} type="button" aria-label={name} title={name} aria-pressed={id === picture} onClick={() => onPick(id)}>
            <img src={`/images/email/${id}.jpg`} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </Panel>
  );
}

const KINDS: Array<[string, string]> = [['', 'All'], ['resource', 'Resources'], ['template', 'Templates']];
const topic = (id: string | null) => DISCOVER_CATEGORIES.find((c) => c.id === id)?.label;
const kind = (listing: DiscoverListing) => {
  const noun = listing.preview?.resourceType ?? { template: 'template', note: 'note', pack: 'thread', resource: 'link' }[listing.kind];
  return noun.charAt(0).toUpperCase() + noun.slice(1);
};

export function DiscoverPanel({ onPick, onClose }: { onPick: (listing: DiscoverListing) => void; onClose: () => void }) {
  const [find, setFind] = useState('');
  const [only, setOnly] = useState('');
  const library = useDiscoverListings();
  const q = find.trim().toLowerCase();
  const shown = (library.data?.listings ?? []).filter(
    (l) => (!only || l.kind === only) && (!q || `${l.title} ${l.description ?? ''} ${topic(l.category) ?? ''}`.toLowerCase().includes(q)),
  );
  return (
    <Panel title="Add from Discover" onClose={onClose}>
      <input type="search" className="proto-settings-field__input" aria-label="Find in Discover" placeholder="Find in Discover" autoFocus value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="proto-chip-bar" role="group" aria-label="Show">
        {KINDS.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={only === id} className={`proto-chip${only === id ? ' proto-chip--selected' : ''}`} onClick={() => setOnly(id)}>{name}</button>
        ))}
      </div>
      {library.isError ? <p className="admin-emails__quiet" role="alert">Discover didn’t load. Close this and try again.</p> : null}
      {library.isLoading ? <p className="admin-emails__quiet">Loading…</p> : null}
      {library.data && !shown.length ? <p className="admin-emails__quiet">Nothing in Discover matches that.</p> : null}
      <ul className="admin-emails__picks">
        {shown.map((l) => (
          <li key={l.slug}>
            <button type="button" onClick={() => onPick(l)}>
              <strong>{l.title}</strong>
              <span className="admin-emails__quiet">{[kind(l), topic(l.category)].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The verses come as the reader's HTML, with a small number before each one. An email gets the words. */
export function verseWords(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('sup, .passage-chapter-heading').forEach((el) => el.replaceWith(' '));
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function PassagePanel({ onPick, onClose }: { onPick: (words: string, reference: string) => void; onClose: () => void }) {
  const [reference, setReference] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'missing'>('idle');

  async function add(event: FormEvent) {
    event.preventDefault();
    setState('loading');
    try {
      // BSB is public domain, so any amount of it can be emailed.
      const verse = await api.post<{ reference: string; text: string }>('/api/scripture/fetch-verse', { reference: reference.trim(), translation: 'BSB' });
      onPick(verseWords(verse.text), `${verse.reference.replace(/(\d)-(\d)/g, '$1–$2')}, BSB`);
    } catch {
      setState('missing');
    }
  }

  return (
    <Panel title="Add a passage" onClose={onClose}>
      <form className="admin-emails__row" onSubmit={add}>
        <input className="proto-settings-field__input" aria-label="Passage" placeholder="Lamentations 3:22-23" autoFocus value={reference} onChange={(e) => (setReference(e.target.value), setState('idle'))} />
        <button type="submit" className="proto-settings-btn proto-ink-on-accent" disabled={!reference.trim() || state === 'loading'}>Add</button>
      </form>
      <p className="admin-emails__quiet" role={state === 'missing' ? 'alert' : undefined}>
        {state === 'missing' ? 'That passage wasn’t found. Write it like Lamentations 3:22-23.' : 'It comes in from the Berean Standard Bible.'}
      </p>
    </Panel>
  );
}
