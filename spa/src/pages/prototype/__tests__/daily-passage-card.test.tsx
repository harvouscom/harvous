/**
 * Today's passage as a card at the top of Activity, until it is acted on.
 *
 * Rendered, with the real VOTD cache update, because the behaviour worth pinning is what
 * each action does to *where the passage is*: acting on it folds the card (in this cache, and
 * via the server on every other device); dismissing hides it; neither happens by accident.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const navigate = vi.fn();
const setQueriesData = vi.fn();
const beginPrototypeComposeSession = vi.fn();
const fetchSpy = vi.fn(async () => new Response('{}'));

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, userId: 'user_1', getToken: async () => 't' }),
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: () => {}, setQueriesData }),
}));
vi.mock('../../../layouts/proto-shell-context', () => ({
  useProtoShell: () => ({ isMobileSidebar: false, closeDrawer: () => {}, beginPrototypeComposeSession }),
}));

const { default: PrototypeDailyPassageCard, dailyPassageShowsCard } = await import(
  '../PrototypeDailyPassageCard'
);

const votd = {
  reference: 'Psalm 18:1-2',
  translation: 'NET',
  textHtml: '<sup class="verse-num">1</sup>I love you, LORD, my strength.',
  actedToday: false,
};

const todaysNote = {
  id: 'note_1',
  title: 'Psalm 18:1-2',
  content: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as never;

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /^More for/ }));

const lastEngagement = () => {
  const call = fetchSpy.mock.calls.at(-1) as unknown as [string, RequestInit] | undefined;
  return call ? (JSON.parse(String(call[1].body)) as { action: string }).action : null;
};

/* The fold, read back through the updater the card handed to the VOTD cache. */
const actedAfterUpdate = () => {
  const updater = setQueriesData.mock.calls.at(-1)?.[1] as ((v: typeof votd) => typeof votd) | undefined;
  return updater ? updater(votd).actedToday : undefined;
};

describe('where the passage sits', () => {
  it('takes the card while there are words and it has not been acted on', () => {
    expect(dailyPassageShowsCard(votd)).toBe(true);
  });

  it('folds to the row once acted on, here or on another device', () => {
    expect(dailyPassageShowsCard({ ...votd, actedToday: true })).toBe(false);
  });

  it('is the row when there are no words to show', () => {
    // A failed text lookup costs the words, not the passage.
    expect(dailyPassageShowsCard({ reference: 'Psalm 18:1-2', translation: 'NET' })).toBe(false);
  });
});

describe('the card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('fetch', fetchSpy);
  });

  it('shows the words, the reference and the translation', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    /* No label row: the region carries the card's name for anyone who cannot see it. */
    expect(screen.getByRole('region', { name: 'Today’s passage' })).toBeTruthy();
    /* The signature sets a range with an en dash. */
    expect(document.querySelector('.proto-daily-passage__title')?.textContent).toBe('Psalm 18:1\u20132');
    /* The translation signs the reference, full name as its label. */
    const chip = document.querySelector('.proto-daily-passage__trans');
    expect(chip?.textContent).toBe('NET');
    expect(chip?.getAttribute('title')).toBe('NET Bible');
    expect(screen.getByText(/I love you, LORD, my strength\./)).toBeTruthy();
    expect(document.getElementById('todays-passage')).toBeTruthy();
  });

  it("is the same card for a Catholic reader, with the day's Gospel as the passage", () => {
    const gospelVotd = {
      reference: 'Luke 11:47-54',
      translation: 'NABRE',
      textHtml: '<sup class="verse-num">47</sup>Woe to you! You build the memorials of the prophets.',
      actedToday: false,
      readings: {
        title: 'Thursday of the 28th week in Ordinary Time',
        items: [
          { slot: 'first', label: 'First reading', citation: 'Ephesians 1:1-10', reference: 'Ephesians 1:1-10' },
          { slot: 'psalm', label: 'Responsorial Psalm', citation: 'Psalm 98:1, 2-3ab', reference: 'Psalms 98:1-3' },
          { slot: 'gospel', label: 'Gospel', citation: 'Luke 11:47-54', reference: 'Luke 11:47-54' },
        ],
      },
    };
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={gospelVotd as never} />);
    expect(screen.getByRole('region', { name: 'Today’s Gospel' })).toBeTruthy();
    expect(document.querySelector('.proto-daily-passage__title')?.textContent).toBe('Luke 11:47\u201354');
    // No reading chips: the other readings are not on the card.
    expect(screen.queryByText('Ephesians 1:1-10')).toBeNull();
    expect(screen.getByRole('button', { name: 'Read chapter, Luke 11:47\u201354' })).toBeTruthy();
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Write a note' })).toBeTruthy();
  });

  it('opening it in the reader folds it and tells the server', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    fireEvent.click(screen.getByRole('button', { name: /^Read chapter/ }));
    expect(actedAfterUpdate()).toBe(true);
    expect(lastEngagement()).toBe('open_reader');
    expect(navigate).toHaveBeenCalled();
  });

  it('a tap anywhere on the card opens the chapter, as a row opens its note', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    fireEvent.click(screen.getByText(/I love you, LORD, my strength\./));
    expect(lastEngagement()).toBe('open_reader');
    expect(navigate).toHaveBeenCalled();
  });

  it('the ⋯ opens its menu without opening the chapter', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    openMenu();
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('taking a note composes on the passage, folds it, and records the note', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Write a note' }));
    expect(beginPrototypeComposeSession).toHaveBeenCalled();
    expect(actedAfterUpdate()).toBe(true);
    expect(lastEngagement()).toBe('add_note');
  });

  it('opens the note on the pill with the passage quoted under it, in the card\'s translation', () => {
    render(
      <PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={{ ...votd, translation: 'ESV' }} />,
    );
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Write a note' }));
    const html = beginPrototypeComposeSession.mock.calls[0]?.[0]?.seed?.contentHtml as string;
    expect(html).toContain('data-scripture-reference="Psalm 18:1-2"');
    expect(html).toContain('data-scripture-translation="ESV"');
    expect(html).toContain('<blockquote');
    expect(html).toContain('data-scripture-quote-translation="ESV"');
    // The verse number is chrome, not words: "1I love you" would be the tell.
    expect(html).toContain('<p>I love you, LORD, my strength.</p>');
  });

  it('offers the note already started today instead of a second one', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[todaysNote]} votd={votd} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open your note' }));
    expect(beginPrototypeComposeSession).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ params: { noteId: expect.any(String) } }));
  });

  it('"Not today" hides it without counting as acting on it', () => {
    render(<PrototypeDailyPassageCard homeSpaceId="space_1" notes={[]} votd={votd} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Not today' }));
    expect(screen.queryByRole('region', { name: 'Today’s passage' })).toBeNull();
    expect(setQueriesData).not.toHaveBeenCalled();
    expect(lastEngagement()).toBe('dismiss');
  });
});
