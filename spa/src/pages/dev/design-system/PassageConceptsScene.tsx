/**
 * Today's passage, compact concepts (Dec 2026). Derek: the signed epigraph is "too messy and
 * takes up too much space". Each concept keeps the words first and the card unlike the Home
 * rows, and drops the label row, the hairline and the two full-width buttons in its own way.
 * Static mocks for picking one; the chosen one is built in PrototypeDailyPassageCard.
 */
import Icon from '@/components/react/Icon';
import { ProtoShellProvider } from '../../../layouts/proto-shell-context';
import PrototypeDailyPassageCard from '../../prototype/PrototypeDailyPassageCard';
import type { VotdToday } from '../../../lib/votd-today';

const VOTD: VotdToday = {
  reference: 'John 1:9',
  translation: 'KJV',
  textHtml:
    '<sup class="verse-num">9</sup>That was the true Light, which lighteth every man that cometh into the world.',
  actedToday: false,
};

const CSS = `
.pc-card { container-type: inline-size; }
@container (max-width: 330px) { .pc-narrow-hide, .pcA-row .pcA-dash { display: none; } }
.pc-card { display: grid; gap: 10px; padding: 14px 18px; position: relative; }
.pc-verse.proto-review-dock__verse { margin: 0; padding: 0; background: none; border-radius: 0;
  font-size: 17px; line-height: 1.5; text-wrap: pretty; }
.pc-verse sup.verse-num { font-size: 0.6875rem; font-weight: 600; vertical-align: super; margin-inline-end: 0.25em; }
.pc-row { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: nowrap; }
.pc-links { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.pcC .pc-row { flex-wrap: wrap; row-gap: 2px; }
.pc-sig { display: flex; align-items: baseline; gap: 6px; min-width: 0; margin-inline-end: auto; }
.pc-dash { color: var(--pds-text-tertiary); }
.pc-ref { font-size: 0.875rem; font-weight: 600; color: var(--pds-text-primary); }
.pc-trans { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.04em; color: var(--pds-text-tertiary); }
.pc-label { font-size: 0.8125rem; font-weight: 500; color: var(--pds-text-tertiary); }
.pc-x { width: 28px; height: 28px; border-radius: 999px; flex: none; }
.pc-btn.proto-settings-btn { gap: 5px; white-space: nowrap; padding: 0 10px; flex: none; }
.pc-sig { flex: 1 1 auto; overflow: hidden; white-space: nowrap; }
.pc-link { appearance: none; border: 0; background: none; padding: 4px 2px; font: inherit; font-size: 0.875rem;
  font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
html.harvous-prototype-route button[class*='proto-'].pc-link, html.harvous-prototype-route button.pc-link,
button.pc-link, button.pc-link * { color: var(--pds-accent) !important; }
.pc-dot { color: var(--pds-text-tertiary); }

/* B: the reference leads, actions sit on the same line. */
.pcB .pc-sig { align-items: baseline; }

/* C: × in the corner, aligned to the first line of the words. */
.pcC .pc-verse { padding-inline-end: 28px; }
.pcC .pc-x { position: absolute; top: 12px; right: 10px; }

/* D: the whole card is the way into the reader. */
.pcD { cursor: pointer; }
.pcD:hover { background: var(--pds-bg-row-hover); }
.pcD .pc-more { width: 28px; height: 28px; border-radius: 999px; flex: none; }
.pc-menu { position: absolute; right: 12px; bottom: -86px; z-index: 2; min-width: 170px; padding: 4px;
  border-radius: 12px; background: var(--pds-bg-popover-solid); box-shadow: 0 8px 24px rgba(0,0,0,.12), 0 0 0 1px var(--pds-border-soft); }
.pc-menu div { display: flex; gap: 8px; align-items: center; padding: 8px 10px; font-size: 0.875rem; border-radius: 8px; color: var(--pds-text-primary); }
.pc-menu div:first-child { background: var(--pds-bg-row-hover); }
`;

function Verse() {
  return (
    <p
      className="proto-review-dock__verse proto-review-dock__verse--scripture pc-verse"
      dangerouslySetInnerHTML={{ __html: VOTD.textHtml ?? '' }}
    />
  );
}

function Sig({ dash = true }: { dash?: boolean }) {
  return (
    <span className="pc-sig">
      {dash ? <span className="pc-dash pcA-dash">{'—'}</span> : null}
      <span className="pc-ref">John 1:9</span>
      <span className="pc-trans">KJV</span>
    </span>
  );
}

function X({ className = '' }: { className?: string }) {
  return (
    <button type="button" className={`proto-side-panel__action-btn pc-x ${className}`} aria-label="Not today">
      <Icon name="xmark" size={12} aria-hidden />
    </button>
  );
}

function SmallBtn({ icon, label }: { icon: 'book-open' | 'pen-to-square'; label: string }) {
  return (
    <button type="button" className="proto-settings-btn proto-settings-btn--secondary proto-settings-btn--compact pc-btn">
      <Icon name={icon} size={12} aria-hidden />
      {label}
    </button>
  );
}

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="proto-glass-surface proto-glass-surface--panel proto-list-panel proto-feed-today__passage">
      <div className={`pc-card ${className}`}>{children}</div>
    </div>
  );
}

/** A: words, then one line that signs them and holds both actions and the ×. */
function ConceptA() {
  return (
    <Panel className="pcA">
      <Verse />
      <div className="pc-row pcA-row">
        <Sig />
        <SmallBtn icon="book-open" label="Read" />
        <SmallBtn icon="pen-to-square" label="Note" />
        <X />
      </div>
    </Panel>
  );
}

/** B: the reference is the head, with the actions on its line; the words close the card. */
function ConceptB() {
  return (
    <Panel className="pcB">
      <div className="pc-row">
        <span className="pc-sig">
          <span className="pc-label pc-narrow-hide">Today</span>
          <span className="pc-dot pc-narrow-hide">·</span>
          <span className="pc-ref">John 1:9</span>
          <span className="pc-trans">KJV</span>
        </span>
        <SmallBtn icon="book-open" label="Read" />
        <SmallBtn icon="pen-to-square" label="Note" />
        <X />
      </div>
      <Verse />
    </Panel>
  );
}

/** C: no buttons at all. Words, a signature, and two quiet blue links; the × sits in the corner. */
function ConceptC() {
  return (
    <Panel className="pcC">
      <Verse />
      <div className="pc-row">
        <Sig />
        <span className="pc-links">
          <button type="button" className="pc-link">
            Read chapter
          </button>
          <span className="pc-dot">·</span>
          <button type="button" className="pc-link">
            Write a note
          </button>
        </span>
      </div>
      <X />
    </Panel>
  );
}

/** D: just the words and the signature. Tap the card to read; one ⋯ holds Write a note and Not today. */
function ConceptD({ menuOpen = false }: { menuOpen?: boolean }) {
  return (
    <Panel className="pcD">
      <Verse />
      <div className="pc-row">
        <Sig />
        <button type="button" className="proto-side-panel__action-btn pc-more" aria-label="More">
          <Icon name="ellipsis-vertical" size={14} aria-hidden />
        </button>
      </div>
      {menuOpen ? (
        <div className="pc-menu" role="menu">
          <div>
            <Icon name="pen-to-square" size={13} aria-hidden /> Write a note
          </div>
          <div>
            <Icon name="xmark" size={13} aria-hidden /> Not today
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

const CONCEPTS: { id: string; label: string; render: (wide: boolean) => React.ReactNode }[] = [
  {
    id: 'now',
    label: 'Now',
    render: () => <PrototypeDailyPassageCard homeSpaceId="fixture-space" notes={[]} votd={VOTD} />,
  },
  { id: 'a', label: 'A · One signed line', render: () => <ConceptA /> },
  { id: 'b', label: 'B · Reference first', render: () => <ConceptB /> },
  { id: 'c', label: 'C · Quiet links', render: () => <ConceptC /> },
  { id: 'd', label: 'D · Just the words', render: () => <ConceptD /> },
];

function Sheet({ width, children }: { width: number; children: React.ReactNode }) {
  return (
    <article className="proto-feed-sheet" style={{ flex: 'none', width }}>
      <div
        className="proto-feed-sheet__body"
        style={{ overflow: 'visible', maskImage: 'none', WebkitMaskImage: 'none', paddingBottom: 20 }}
      >
        <div className="proto-feed-today">{children}</div>
      </div>
    </article>
  );
}

export default function PassageConceptsScene() {
  return (
    <ProtoShellProvider>
      <style>{CSS}</style>
      <div className="proto-theme" style={{ display: 'grid', gap: 40 }}>
        {CONCEPTS.map((c) => (
          <section key={c.id} data-concept={c.id} style={{ display: 'grid', gap: 8, padding: 8 }}>
            <p className="pds-caption">{c.label}</p>
            <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start' }}>
              <Sheet width={700}>{c.render(true)}</Sheet>
              <Sheet width={361}>{c.render(false)}</Sheet>
            </div>
          </section>
        ))}
      </div>
    </ProtoShellProvider>
  );
}
