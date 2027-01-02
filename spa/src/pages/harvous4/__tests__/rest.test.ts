import { beforeEach, describe, expect, it, vi } from 'vitest';
import { marksByVerse, pieces } from '../chapter';
import { byBook } from '../kept';
import { QueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { byYear, FINISHED_KEY, finishedLine, finishing, loadFinished, madeUp, splitFinished } from '../finished';
import { belongsTo, CORNER, cornerPhoto, isHardToRead, splitTitle } from '../scan-photo';
import { buildNotebooks, folderId, foldersToStand } from '../shelf';

vi.mock('@/utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const now = new Date('2026-12-31T15:00:00Z');
const text = (words: string) => [{ kind: 'text', text: words }];
const passage = (words: string) => ({ kind: 'reference', text: words });

describe('a photographed page', () => {
  it('takes a short first line as the title, and keeps a passage printed beside it', () => {
    expect(splitTitle([[...text('Heirs of God '), passage('Galatians 4:1-7')], text('1. You were a servant.')])).toEqual({
      title: 'Heirs of God', rest: [[passage('Galatians 4:1-7')], text('1. You were a servant.')],
    });
    expect(splitTitle([text('Heirs of God'), text('An heir is given the house.')]).title).toBe('Heirs of God');
  });
  it('leaves a sentence, a list and a lone line where they are', () => {
    for (const first of ['An heir is given the house.', '1. You were a servant']) {
      expect(splitTitle([text(first), text('More')])).toEqual({ title: '', rest: [text(first), text('More')] });
    }
    expect(splitTitle([text('Heirs of God')]).title).toBe('');
    expect(splitTitle([])).toEqual({ title: '', rest: [] });
  });
  it('finds only its own photo in the page', () => {
    expect(cornerPhoto('<img src="a.jpg" alt=""><p>x</p>')).toBeNull();
    expect(cornerPhoto(`<p>x</p><img src="https://x/a.jpg?a=1&amp;b=2" alt="${CORNER}">`)).toBe('https://x/a.jpg?a=1&b=2');
  });
  it('goes with the page begun after it, not one that was already there', () => {
    const photo = { takenAt: now.getTime() };
    expect(belongsTo(photo, '2026-12-31T15:00:04Z')).toBe(true);
    expect(belongsTo(photo, '2026-12-31T14:00:00Z')).toBe(false);
    expect(belongsTo(photo, null)).toBe(false);
  });
  it('says when it could not be read', () => {
    expect(isHardToRead(40, 88)).toBe(false);
    expect(isHardToRead(40, 30)).toBe(true);
    expect(isHardToRead(1, 95)).toBe(true);
  });
});

describe('finished notebooks', () => {
  const store = new Map<string, string>();
  const client = new QueryClient();
  const kept = () => client.getQueryData(FINISHED_KEY);
  const put = vi.spyOn(api, 'put');
  beforeEach(() => {
    store.clear();
    client.clear();
    put.mockReset().mockResolvedValue({ success: true });
    vi.stubGlobal('window', {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    });
  });
  const shelf = buildNotebooks({
    navigation: undefined, threads: [], plans: [], gatherings: [], noteCount: 3, now,
    folders: [{ name: 'Jonah', updatedAt: null, pages: [] }, { name: 'Ruth', updatedAt: null, pages: [] }],
  });
  const jonah = shelf.find((n) => n.title === 'Jonah')!;

  it('moves one off the shelf, and back', async () => {
    const { finish, studyAgain } = finishing(client);
    await finish(jonah.id, 'Jonah');
    const split = splitFinished(shelf, kept() as Record<string, string>);
    expect(split.done.map((one) => one.notebook.title)).toEqual(['Jonah']);
    expect(split.open).not.toContain(jonah);
    await studyAgain(jonah.id, 'Jonah');
    expect(kept()).toEqual({});
    expect(put.mock.calls.map(([, body]) => (body as { finishedAt: string | null }).finishedAt === null)).toEqual([false, true]);
  });
  it('puts it back on the shelf when it could not be saved', async () => {
    put.mockRejectedValue(new Error('offline'));
    await finishing(client).finish(jonah.id, 'Jonah');
    expect(kept()).toEqual({});
  });
  it('takes the date along to a new name, and loses nothing when that fails', async () => {
    const at = now.toISOString();
    client.setQueryData(FINISHED_KEY, { old: at });
    await finishing(client).renamed('old', 'new');
    expect(kept()).toEqual({ new: at });
    put.mockRejectedValue(new Error('offline'));
    await finishing(client).renamed('new', 'newer');
    expect(kept()).toEqual({ new: at });
  });
  it('hands over what only this browser knew, once', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ finished: { a: '2026-01-01T00:00:00.000Z' } });
    store.set('harvous-4-finished', JSON.stringify({ a: '2020-01-01T00:00:00.000Z', b: now.toISOString(), c: 'soon' }));
    expect(await loadFinished()).toEqual({ a: '2026-01-01T00:00:00.000Z', b: now.toISOString() });
    expect(put).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });
  it('keeps an old finished folder, and gives its place to another', () => {
    const folders = Array.from({ length: 15 }, (_, i) => ({ name: `Folder ${i}` }));
    const names = foldersToStand(folders, { [folderId('Folder 2')]: now.toISOString(), [folderId('Folder 14')]: now.toISOString() }).map((f) => f.name);
    expect(names).toHaveLength(14);
    expect(names).toContain('Folder 14');
    expect(names).toContain('Folder 12');
    expect(names).not.toContain('Folder 13');
  });
  it('never finishes the year, and ignores a date it cannot read', () => {
    const year = shelf.find((n) => n.target.kind === 'all-notes')!;
    expect(splitFinished(shelf, { [year.id]: now.toISOString(), [jonah.id]: 'soon' }).done).toEqual([]);
  });
  it('stands them by year, newest first', () => {
    const years = byYear(madeUp(now)).map(({ year }) => year);
    expect(years).toEqual([...years].sort((a, b) => b - a));
    expect(finishedLine(madeUp(now))).toBe(`20 notebooks since ${years.at(-1)}`);
    expect(finishedLine(madeUp(now).slice(0, 1))).toBe('1 notebook');
  });
});

describe('a chapter', () => {
  const mark = (x: object) => ({ id: 'h', scriptureReference: 'Romans 8:12', highlightAccent: 'warmAmber', spanKey: null, excerpt: '', ...x }) as never;
  const note = (x: object) => ({ noteId: 'n', verse: 15, verseEnd: null, chapterEnd: null, title: 'Abba', ...x }) as never;

  it('puts marks and notes on every verse they cover, and no further than the chapter', () => {
    const marks = marksByVerse(
      [mark({}), mark({ scriptureReference: 'Romans 8:38-41' }), mark({ scriptureReference: 'Romans 8' }), mark({ scriptureReference: 'Romans 8:15', spanKey: 'x', excerpt: 'Abba, Father' })],
      [note({ verseEnd: 16 }), note({})], 39,
    );
    expect([...marks.keys()].sort((a, b) => a - b)).toEqual([12, 15, 16, 38, 39]);
    expect(marks.get(15)).toMatchObject({ accent: null, excerpts: [{ text: 'Abba, Father' }] });
    expect(marks.get(15)!.notes).toHaveLength(1);
  });
  it('cuts a verse at its marked words and loses none of it', () => {
    const verse = 'whereby we cry, Abba, Father.';
    const cut = pieces(verse, [{ text: 'Abba, Father', accent: 'skyBlue' }, { text: 'not here', accent: 'violet' }]);
    expect(cut.map((piece) => piece.text).join('')).toBe(verse);
    expect(cut.filter((piece) => piece.accent)).toEqual([{ text: 'Abba, Father', accent: 'skyBlue' }]);
  });
});

describe('everything you keep', () => {
  it('goes by Bible book and verse, with marks on your own notes last', () => {
    const row = (id: string, scriptureReference: string | null, words: string | null) => ({ id, scriptureReference, scripturePassageExcerpt: words, highlightAccentRaw: 'nonsense' }) as never;
    const books = byBook([row('a', null, 'mine'), row('b', 'Romans 8:17', 'x'), row('c', 'Psalms 23:4', 'y'), row('d', 'Romans 8:5', 'z'), row('e', 'Romans 8:1', null)], ['Psalms', 'Romans']);
    expect(books.map((book) => book.title)).toEqual(['Psalms', 'Romans', 'In your notes']);
    expect(books[1].marks.map((one) => one.id)).toEqual(['d', 'b']);
    expect(books[1].marks[0].accent).toBe('neutral');
  });
});
