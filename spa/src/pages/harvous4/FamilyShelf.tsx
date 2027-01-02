/**
 * A shelf for the family (Derek, 2027-01-01, canvas page 27, B): the notebook you share, then one for
 * each child. A tap on a child's notebook is for the parent: open it for them, or look after it. Every
 * row leads to the page in Settings that already does it, so nothing about a child is decided here.
 */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import Icon, { type IconName } from '@/components/react/Icon';
import { prototypeHref } from '@/lib/prototype-path';
import { defaultChildPreferences, servedChildTranslations } from '../../../../shared/child-notebook';
import { useFamily } from '../../hooks/queries/useFamily';
import { useChildAccountsStatus } from '../family/useChildAccountsStatus';
import type { FamilyChild } from '../family/types';
import ChildCoverSymbol from '../prototype/ChildCoverSymbol';
import Layer from './Layer';
import { paint } from './Notebook';
import { Board, Standing } from './Shelf';
import type { Cover, Notebook } from './shelf';
import { trying } from './try';

const COVERS: Record<string, Cover> = {
  blue: 'blue', green: 'green', purple: 'purple', pink: 'pink', orange: 'orange', yellow: 'ochre',
};

export type Child = Pick<FamilyChild, 'id' | 'displayName' | 'status' | 'notebookPreferences' | 'bibleTranslations'>;

/** Made up, for `/?try=family`: children's notebooks are never copied to the test site. */
export const TRY_CHILDREN: Child[] = [
  { id: '', displayName: 'Noah', status: 'active', bibleTranslations: ['ERV', 'CEV'], notebookPreferences: { ...defaultChildPreferences, coverColor: 'blue', coverPattern: 'stripes', coverSymbol: 'sailboat' } },
  { id: '', displayName: 'Ruth', status: 'active', bibleTranslations: ['ERV'], notebookPreferences: { ...defaultChildPreferences, coverColor: 'pink', coverPattern: 'dots', coverSymbol: 'star' } },
];
export const TRY_FAMILY: Notebook = {
  id: 'try-family', title: 'Our family', cover: 'ochre', glyph: 'tree', next: null, line: 'Psalm 23, together',
  who: { kind: 'people', label: 'Just us' }, pages: 3, fresh: 0, year: 2027, book: null, target: { kind: 'all-notes' },
};

export function ChildCover({ child, small = true }: { child: Child; small?: boolean }) {
  const look = child.notebookPreferences ?? defaultChildPreferences;
  return (
    <span className={`h4-cover h4-cover--child${small ? '' : ' h4-cover--held'}`} style={paint(COVERS[look.coverColor] ?? 'blue')} aria-hidden>
      <span className="h4-cover__face" data-pattern={look.coverPattern}>
        <span className="h4-cover__sticker">
          {look.coverSymbol === 'initial' ? child.displayName.charAt(0).toUpperCase() : <ChildCoverSymbol symbol={look.coverSymbol} size={small ? 24 : 28} />}
        </span>
      </span>
    </span>
  );
}

function ChildSheet({ child, onClose }: { child: Child; onClose: () => void }) {
  const navigate = useNavigate();
  const go = (search: Record<string, string | boolean>) =>
    void navigate({ to: prototypeHref('settings/child-accounts'), search: child.id ? { child: child.id, ...search } : {} } as any);
  const bibles = servedChildTranslations(child.bibleTranslations ?? []);
  const rows: { icon: IconName; title: string; line: string; pane: string }[] = [
    { icon: 'book-open', title: 'Bibles they can read', line: bibles.join(', '), pane: 'bible' },
    { icon: 'church', title: 'From church', line: 'Kids ministries you approve', pane: 'ministries' },
    { icon: 'lock', title: 'Privacy', line: 'Where it is open, and signing out', pane: 'privacy' },
    { icon: 'arrow-right', title: 'When they turn 13', line: 'It moves into their own account', pane: 'move' },
  ];
  const name = `${child.displayName}’s notebook`;
  return (
    <Layer
      label={name}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="h4-go" onClick={() => go({ open: true })}>Open for {child.displayName}</button>
          <button type="button" className="h4-pill" onClick={() => go({ pane: 'notes' })}>Read pages</button>
        </>
      }
    >
      <div className="h4-held">
        <ChildCover child={child} small={false} />
        <div>
          <h2>{name}</h2>
          <p>{child.status === 'active' ? 'Only you and them' : 'Paused'}</p>
        </div>
      </div>
      <ul className="h4-lines h4-lines--open">
        {rows.map((row) => (
          <li key={row.pane}>
            <button type="button" className="h4-line" onClick={() => go({ pane: row.pane })}>
              <span className="h4-line__icon"><Icon name={row.icon} size={14} aria-hidden /></span>
              <span className="h4-line__text"><strong>{row.title}</strong><span>{row.line}</span></span>
              <Icon name="caret-right" size={11} className="h4-line__more" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Layer>
  );
}

/** The family's shared space, so Home can stand it here and not among your own. */
export function useFamilySpaceId(): string | null {
  const { data } = useFamily();
  return data?.family?.spaceAvailable ? data.family.spaceId : null;
}

export default function FamilyShelf({ ours, now, onOpen }: {
  ours: Notebook | null; now: Date; onOpen: (notebook: Notebook) => void;
}) {
  const navigate = useNavigate();
  const family = useFamily().data;
  const status = useChildAccountsStatus().data;
  const [held, setHeld] = useState<Child | null>(null);
  const demo = trying('family');
  const children: Child[] = demo ? TRY_CHILDREN : (status?.children ?? []).filter((child) => child.status !== 'deleted');
  const shared = demo ? TRY_FAMILY : ours;
  if (!shared && !children.length) return null;
  const parent = demo || (family?.family ? family.me.role === 'parent' : false);
  const room = demo || (status?.available && children.length < (status.childNotebookMax ?? 6));
  const count = Math.max(4, (shared ? 1 : 0) + children.length + 1);
  return (
    <section className="h4-shelf h4-shelf--family" aria-label="Family">
      <h3 className="h4-shelf__heading">Family</h3>
      <Board columns={count}>
        {shared ? <Standing notebook={shared} now={now} onOpen={onOpen} /> : null}
        {children.map((child) => (
          <button key={child.id || child.displayName} type="button" className="h4-standing" onClick={() => setHeld(child)}>
            <span className="h4-standing__cover"><ChildCover child={child} /></span>
            <span className="h4-standing__title">{child.displayName}</span>
            <span className="h4-standing__line">{child.status === 'active' ? 'Their own' : 'Paused'}</span>
          </button>
        ))}
        {parent && room ? (
          <button type="button" className="h4-standing" onClick={() => void navigate({ to: prototypeHref('settings/child-accounts'), search: { setup: true } } as any)}>
            <span className="h4-standing__cover"><span className="h4-blank h4-blank--child" aria-hidden><Icon name="plus" size={14} /></span></span>
            <span className="h4-standing__title">Add a child</span>
            <span className="h4-standing__line">Under 13</span>
          </button>
        ) : null}
      </Board>
      {held ? <ChildSheet child={held} onClose={() => setHeld(null)} /> : null}
    </section>
  );
}
