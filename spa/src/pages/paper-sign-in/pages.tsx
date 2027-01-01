/**
 * What is written on the sheets behind the one you are using.
 *
 * Someone with notes sees their own newest ones, never a locked one. The sample pages are for
 * people we don't know yet and people who haven't written anything.
 */
import type { ReactNode } from 'react';
import { guestHighlights, guestNotes } from '../../lib/guest-store';

export interface Page {
  when?: string;
  title: string;
  by?: string;
  body: ReactNode;
}

export interface PageSet {
  /** Near left, far left, near right, far right, as a computer shows them. */
  pages: readonly (Page | null)[];
  /** The two a phone has room for: the nearer one, then the one behind it. */
  phone: readonly [number, number];
  own: boolean;
}

const Said = ({ who, children }: { who: string; children: ReactNode }) => (
  <span className="paper-page__said">
    <span className={`paper-page__who paper-page__who--${who.toLowerCase()}`}>{who}</span>
    <span>{children}</span>
  </span>
);

export const SAMPLE_PAGES: PageSet = {
  own: false,
  phone: [1, 2],
  pages: [
    {
      title: 'Luke 2',
      by: 'Our family, by candlelight',
      body: (
        <>
          And she brought forth her firstborn son, and wrapped him in <mark>swaddling clothes</mark>, and laid him in a
          manger.
        </>
      ),
    },
    {
      title: 'Psalm 23',
      body: (
        <>
          The Lord is my shepherd; I shall not want. He maketh me to <u>lie down in green pastures</u>: he leadeth me
          beside the <mark>still waters</mark>. He restoreth my soul: he leadeth me in the{' '}
          <u className="paper-page__other">paths of righteousness</u> for his name’s sake.
        </>
      ),
    },
    {
      title: 'Romans 8:14',
      body: (
        <>
          For as many as are <mark>led by the Spirit of God</mark>, they are the sons of God.
          <Said who="S">Led, not driven.</Said>
          <Said who="J">So the question is who I follow.</Said>
        </>
      ),
    },
    {
      title: 'Living by the Spirit',
      by: 'Romans Study Group',
      body: (
        <>
          <Said who="S">Heirs do not earn the house.</Said>
          <Said who="J">Nothing on the list can separate us.</Said>
          <Said who="E">The Spirit prays when I cannot.</Said>
        </>
      ),
    },
  ],
};

const DAY_MS = 86_400_000;

/** "Just now", "Today", "Yesterday", then the date. */
export function whenWritten(at: string | Date, now = new Date()): string {
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return '';
  if (now.getTime() - then.getTime() < 60 * 60_000) return 'Just now';
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(then)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  // December needs no year in January.
  const year = days < 300 ? undefined : ('numeric' as const);
  return then.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year });
}

/** A note's words without its formatting, about as much as one page holds; the paper cuts off the rest. */
export function plainWords(html: string, limit = 480): string {
  const doc = new DOMParser().parseFromString(
    html.replace(/<\/(p|h\d|li|blockquote|div)>|<br\s*\/?>/gi, '$& '),
    'text/html',
  );
  const words = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  return words.length > limit ? `${words.slice(0, limit).replace(/\s+\S*$/, '')}…` : words;
}

/** Up to four pages of their own, the rest left blank. Null when there is nothing to show. */
function ownPages(pages: Page[]): PageSet | null {
  if (pages.length === 0) return null;
  return { own: true, phone: [0, 1], pages: [0, 1, 2, 3].map((i) => pages[i] ?? null) };
}

/** Dated by when it was written: the app touches `updatedAt` itself when it files a note. */
export interface RecentNote {
  title: string | null;
  content: string | null;
  contentEncrypted: boolean;
  createdAt: string;
}

export function pagesFromNotes(notes: readonly RecentNote[], now = new Date()): PageSet | null {
  const pages = notes
    .filter((note) => !note.contentEncrypted)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((note) => ({
      when: whenWritten(note.createdAt, now),
      title: note.title === 'Untitled Note' ? '' : (note.title ?? ''),
      body: plainWords(note.content ?? ''),
    }))
    .filter((page) => page.title || page.body);
  return ownPages(pages.slice(0, 4));
}

/** What someone made while trying Harvous without an account, the newest first. */
export function pagesFromTrying(now = new Date()): PageSet | null {
  const notes = guestNotes().map((note) => ({
    at: note.updatedAt,
    page: { when: whenWritten(note.updatedAt, now), title: note.title, body: plainWords(note.contentHtml) } as Page,
  }));
  const highlights = guestHighlights().map((highlight) => ({
    at: highlight.createdAt,
    page: {
      title: highlight.reference,
      body: (
        <>
          <mark>{plainWords(highlight.excerpt)}</mark> {plainWords(highlight.miniNoteBody ?? '')}
        </>
      ),
    } as Page,
  }));
  return ownPages(
    [...notes, ...highlights]
      .filter(({ page }) => page.title || page.body)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map(({ page }) => page)
      .slice(0, 4),
  );
}
