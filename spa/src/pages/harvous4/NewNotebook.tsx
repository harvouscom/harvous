/**
 * Starting a notebook (canvas page 28, C): a name, a blank one, or one that is ready. "See all" opens
 * the shelves of ready ones, and any of them can be looked through before it goes on yours.
 */
import { useState, type ReactNode } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { discoverListingStepCount, useDiscoverListings, type DiscoverListing } from '../../hooks/queries/useDiscoverListings';
import { useInstallDiscoverListing } from '../../hooks/mutations/useDiscoverMutations';
import { useAddPagesToNotebook } from './use-add-pages';
import { toastError } from '../../lib/error-copy';
import Layer from './Layer';
import { NotebookGlyph, paint } from './Notebook';
import { coverFor, glyphFor, type Cover, type Glyph } from './shelf';
import { findStarters, shown, SHEETS, STUDIES, type Starter } from './starters';
import { useStartNotebook } from './use-start-notebook';

function CoverButton({ cover, glyph, title, line, onOpen }: {
  cover: Cover; glyph: Glyph; title: string; line: string; onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className="h4-standing" onClick={onOpen}>
        <span className="h4-standing__cover">
          <span className="h4-cover" style={paint(cover)} aria-hidden>
            <span className="h4-cover__face"><NotebookGlyph glyph={glyph} /></span>
          </span>
        </span>
        <span className="h4-standing__title">{title}</span>
        <span className="h4-standing__line">{line}</span>
      </button>
    </li>
  );
}

const starterCover = (starter: Starter, onOpen: (starter: Starter) => void) => (
  <CoverButton key={starter.id} {...starter} onOpen={() => onOpen(starter)} />
);

const sharedLine = (listing: DiscoverListing) => {
  const steps = discoverListingStepCount(listing);
  if (steps) return steps === 1 ? '1 step' : `${steps} steps`;
  const pages = listing.preview?.noteCount;
  return pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : listing.authorDisplayName ?? 'Shared';
};

function Fact({ icon, title, line }: { icon: IconName; title: string; line: string }) {
  return (
    <li>
      <div>
        <span className="h4-rows__tile"><Icon name={icon} size={15} aria-hidden /></span>
        <span className="h4-rows__text"><strong>{title}</strong><span>{line}</span></span>
      </div>
    </li>
  );
}

function Take({ cover, glyph, title, line, children }: {
  cover: Cover; glyph: Glyph; title: string; line: string; children: ReactNode;
}) {
  return (
    <>
      <div className="h4-take">
        <span className="h4-cover" style={paint(cover)} aria-hidden>
          <span className="h4-cover__face"><NotebookGlyph glyph={glyph} /></span>
        </span>
        <div><h2>{title}</h2><p>{line}</p></div>
      </div>
      <ul className="h4-rows">{children}</ul>
    </>
  );
}

type Look = { kind: 'starter'; starter: Starter } | { kind: 'shared'; listing: DiscoverListing };

export type StartAt = 'start' | 'all' | 'together';

export default function NewNotebook({ onClose, startAt = 'start' }: { onClose: () => void; startAt?: StartAt }) {
  const { isMobileSidebar } = useProtoShell();
  const { start, startBlank, startTogether, busy } = useStartNotebook();
  const shared = (useDiscoverListings({ kind: 'pack' }).data?.listings ?? []).filter((one) => one.kind === 'pack');
  const install = useInstallDiscoverListing();
  const addPages = useAddPagesToNotebook();
  const [all, setAll] = useState(startAt === 'all');
  const [look, setLook] = useState<Look | null>(null);
  const [text, setText] = useState('');
  const [inside, setInside] = useState(false);
  const typed = text.trim().slice(0, 60);
  const working = busy || install.isPending;

  const then = async (work: Promise<boolean>) => {
    if (await work) onClose();
  };
  const open = (next: Look | null) => {
    setInside(false);
    setLook(next);
  };
  const lookAt = (starter: Starter) => open({ kind: 'starter', starter });

  const takeShared = async (listing: DiscoverListing): Promise<boolean> => {
    try {
      const { createdIds } = await install.mutateAsync(listing.slug);
      /* A study plan stands on the shelf by itself. Loose pages are kept together under their title. */
      if (!discoverListingStepCount(listing) && createdIds.noteIds?.length) await addPages(listing.title, createdIds.noteIds);
      return true;
    } catch (error) {
      toastError(error, 'Could not put that on your shelf');
      return false;
    }
  };

  if (look) {
    const back = (
      <button type="button" className="h4-pill" onClick={() => open(null)} disabled={working}>Back</button>
    );
    if (look.kind === 'shared') {
      const { listing } = look;
      const titles = listing.preview?.titles ?? [];
      return (
        <Layer label={listing.title} onClose={onClose} width={520} foot={
          <>
            <button type="button" className="h4-go" disabled={working} onClick={() => void then(takeShared(listing))}>Put on shelf</button>
            {back}
          </>
        }>
          <Take cover={coverFor(null, listing.slug)} glyph={glyphFor(listing.title, listing.slug)} title={listing.title} line={listing.description ?? sharedLine(listing)}>
            {titles.slice(0, 8).map((title, i) => <Fact key={i} icon="note-sticky" title={title} line={`Page ${i + 1}`} />)}
            <Fact icon="user" title={listing.authorDisplayName ? `Shared by ${listing.authorDisplayName}` : 'Shared on Harvous'} line="You get your own copy" />
          </Take>
        </Layer>
      );
    }
    const { starter } = look;
    const count = starter.pages.length;
    return (
      <Layer label={starter.title} onClose={onClose} width={520} foot={
        <>
          <button type="button" className="h4-go" disabled={working} onClick={() => void then(start(starter.title, starter))}>Put on shelf</button>
          <button type="button" className="h4-pill" disabled={working} onClick={() => void then(startTogether(starter.title, starter))}>With others</button>
        </>
      }>
        <Take {...starter}>
          {count ? (
            <li>
              <button type="button" aria-expanded={inside} onClick={() => setInside(!inside)}>
                <span className="h4-rows__tile"><Icon name="book-open" size={15} aria-hidden /></span>
                <span className="h4-rows__text">
                  <strong>{count} pages, each with a passage</strong>
                  <span>{inside ? 'One question on each' : 'See what is inside'}</span>
                </span>
                <Icon name={inside ? 'caret-down' : 'caret-right'} size={12} aria-hidden />
              </button>
              {inside ? (
                <ol className="h4-inside">
                  {starter.pages.map((page) => (
                    <li key={page.id}><strong>{page.title}</strong><span>{shown(page.passage)}. {page.ask}</span></li>
                  ))}
                </ol>
              ) : null}
            </li>
          ) : (
            <Fact icon="note-sticky" title="The same page each time" line={[...starter.sheet!.html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]).join(', ')} />
          )}
          <Fact icon="lock" title="What you write is only yours" line="It starts out empty" />
          <Fact icon="pen-to-square" title="Made by Harvous" line="Free to take and to change" />
        </Take>
        <button type="button" className="h4-pill h4-take__back" onClick={() => open(null)}>Back</button>
      </Layer>
    );
  }

  const found = findStarters(typed);
  const foundShared = shared.filter((one) => `${one.title} ${one.description ?? ''}`.toLowerCase().includes(typed.toLowerCase()));
  const studies = found.filter((starter) => !starter.sheet);
  const sheets = found.filter((starter) => starter.sheet);
  const sharedCover = (listing: DiscoverListing) => (
    <CoverButton
      key={listing.slug} cover={coverFor(null, listing.slug)} glyph={glyphFor(listing.title, listing.slug)}
      title={listing.title} line={sharedLine(listing)} onOpen={() => open({ kind: 'shared', listing })}
    />
  );

  if (startAt === 'together') {
    return (
      <Layer label="A notebook together" onClose={onClose} width={480} foot={
        <button type="button" className="h4-go" disabled={working || !typed} onClick={() => void then(startTogether(typed))}>Start together</button>
      }>
        <h2>A notebook together</h2>
        <form className="h4-find" onSubmit={(event) => { event.preventDefault(); if (typed) void then(startTogether(typed)); }}>
          <Icon name="user-group" size={15} aria-hidden />
          <input
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus value={text} maxLength={60} placeholder="What is it about?" aria-label="What is it about?"
            onChange={(event) => setText(event.target.value)}
          />
        </form>
        <ul className="h4-rows">
          <Fact icon="link" title="Send one link" line="Whoever has it can join you" />
          <Fact icon="lock" title="Your own pages stay yours" line="Only what you add here is shared" />
        </ul>
      </Layer>
    );
  }

  if (all && !typed) {
    return (
      <Layer label="Discover" onClose={onClose} width={960}>
        <div className="h4-layer__head">
          <h2>Discover</h2>
          <button type="button" className="h4-pill" onClick={() => setAll(false)}>Back</button>
        </div>
        <div className="h4-layer__row"><h3>Start this week</h3></div>
        <ul className="h4-covers">{STUDIES.map((starter) => starterCover(starter, lookAt))}</ul>
        <div className="h4-layer__row"><h3>Pages to fill in</h3></div>
        <ul className="h4-covers">{SHEETS.map((starter) => starterCover(starter, lookAt))}</ul>
        {shared.length ? (
          <>
            <div className="h4-layer__row"><h3>Shared by others</h3></div>
            <ul className="h4-covers">{shared.map(sharedCover)}</ul>
          </>
        ) : null}
      </Layer>
    );
  }

  return (
    <Layer
      label="New notebook"
      onClose={onClose}
      foot={typed ? (
        <>
          <button type="button" className="h4-go" disabled={working} onClick={() => void then(start(typed))}>Start notebook</button>
          <button type="button" className="h4-pill" disabled={working} onClick={() => void then(startTogether(typed))}>With others</button>
        </>
      ) : undefined}
    >
      <h2>New notebook</h2>
      <form
        className="h4-find"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed) void then(start(typed));
        }}
      >
        <Icon name="magnifying-glass" size={15} aria-hidden />
        <input
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={!isMobileSidebar}
          value={text}
          maxLength={60}
          placeholder="A book, a topic, or a name"
          aria-label="A book, a topic, or a name"
          onChange={(event) => setText(event.target.value)}
        />
      </form>
      {typed ? (
        studies.length + sheets.length + foundShared.length ? (
          <ul className="h4-covers">
            {found.map((starter) => starterCover(starter, lookAt))}
            {foundShared.map(sharedCover)}
          </ul>
        ) : (
          <p className="h4-none">Nothing ready by that name. Start your own and it stands on your shelf.</p>
        )
      ) : (
        <>
          <ul className="h4-covers">
            <li>
              <button type="button" className="h4-standing" disabled={working} onClick={() => void then(startBlank())}>
                <span className="h4-standing__cover"><span className="h4-blank" aria-hidden><Icon name="plus" size={14} /></span></span>
                <span className="h4-standing__title">A blank one</span>
                <span className="h4-standing__line">Name it later</span>
              </button>
            </li>
            {STUDIES.slice(0, isMobileSidebar ? 2 : 3).map((starter) => starterCover(starter, lookAt))}
          </ul>
          <div className="h4-layer__row">
            <h3>Or pages to fill in</h3>
            <button type="button" className="h4-pill h4-pill--small" onClick={() => setAll(true)}>See all</button>
          </div>
          <ul className="h4-rows">
            {SHEETS.slice(0, 2).map((starter) => (
              <li key={starter.id}>
                <button type="button" onClick={() => lookAt(starter)}>
                  <span className="h4-rows__tile"><NotebookGlyph glyph={starter.glyph} /></span>
                  <span className="h4-rows__text"><strong>{starter.title}</strong><span>{starter.line}</span></span>
                  <Icon name="caret-right" size={12} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Layer>
  );
}
