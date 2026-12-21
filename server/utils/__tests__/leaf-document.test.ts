import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadInterleaf, type InterleafEngine } from 'interleaf';
import bibleChapters from '../../../src/data/bible-chapters.json';
import deuterocanonChapters from '../../../src/data/deuterocanon-chapters.json';
import {
  buildLeafDocument,
  parsePassages,
  type LeafDocumentInput,
  type LeafHighlightInput,
  type LeafLabel,
  type LeafNoteInput,
} from '../leaf-document';

// jsdom's encoder hands back another realm's Uint8Array, which the package doesn't recognize. Hoisted
// because it makes its encoder on import.
vi.hoisted(() => {
  globalThis.TextEncoder = class extends TextEncoder {
    encode(text = '') {
      return Uint8Array.from(super.encode(text));
    }
  };
});

let interleaf: InterleafEngine;
beforeAll(async () => {
  // By hand: under jsdom the package takes itself for a browser and tries to fetch it.
  interleaf = await loadInterleaf(readFileSync(createRequire(import.meta.url).resolve('interleaf/wasm')));
});

const pill = (reference: string, label = reference) =>
  `<span class="scripture-pill" data-scripture-reference="${reference}">${label}</span>`;
const mine = (name: string): LeafLabel => ({ name, auto: false, category: null });
const auto = (name: string, category: string | null = null): LeafLabel => ({ name, auto: true, category });

let clock = 0;
const note = (over: Partial<LeafNoteInput>): LeafNoteInput => ({
  id: `note_${++clock}`, title: null, html: '', locked: false, labels: [], date: '2026-12-14',
  createdAt: clock, editedSinceCreated: false, ...over,
});
const highlight = (over: Partial<LeafHighlightInput>): LeafHighlightInput => ({
  kind: 'scriptureLink', parentNoteId: null, accent: 'warmAmber', scriptureReference: 'Romans 8:1',
  translation: 'ESV', phrase: null, anchorText: null, annotation: null, date: '2026-12-15', ...over,
});

/** Build, and hold the result to Interleaf's own parser: no diagnostics, and already formatted. */
async function build(over: Partial<LeafDocumentInput>, bible: Record<string, string[][]> = {}) {
  const built = await buildLeafDocument(
    interleaf,
    { title: 'Harvous notes', author: 'Ana', date: '2026-12-21', notes: [], highlights: [], readings: [], ...over },
    async () => new Map(Object.entries(bible)),
  );
  expect(interleaf.parse(built.content).diagnostics).toEqual([]);
  expect(interleaf.format(built.content).trimEnd()).toBe(built.content.trimEnd());
  return built;
}

/** The text of the one note a body turns into, on Romans 8:1. */
async function prose(html: string, over: Partial<LeafNoteInput> = {}, bible?: Record<string, string[][]>) {
  const { content } = await build({ notes: [note({ title: 'Romans 8:1', html, ...over })] }, bible);
  const notes = interleaf.parse(content).artifacts.filter((artifact) => artifact.kind === 'note');
  expect(notes).toHaveLength(1);
  return (notes[0] as { text: string }).text;
}

const kinds = (content: string) => interleaf.parse(content).artifacts.map((artifact) => artifact.kind);

describe('parsePassages', () => {
  const refsOf = (reference: string) => parsePassages(interleaf, reference).map(({ ref }) => ref);

  it.each([
    ['Romans 8:1', ['ROM.8.1']],
    ['Romans 8:1-4', ['ROM.8.1-4']],
    ['Romans 8:1–4', ['ROM.8.1-4']],
    ['Romans 8', ['ROM.8']],
    ['Romans 5-8', ['ROM.5-8']],
    ['Exodus 6:28-7:7', ['EXO.6.28-7.7']],
    ['Matthew 26:6-13,17-30', ['MAT.26.6-13', 'MAT.26.17-30']],
    ['Song of Songs 2:1', ['SNG.2.1']],
    ['Daniel 13:5', ['SUS.1.5']],
    ['Daniel 14', ['BEL.1']],
    // Ours in NABRE, but past the end of the chapter in `.leaf`'s one numbering.
    ['Sirach 1:35', []],
    ['Esther 11:2', []],
    ['not a reference', []],
  ])('%s', (reference, expected) => {
    expect(refsOf(reference)).toEqual(expected);
  });

  it('keeps our own chapter numbers beside the ref, for looking up Bible text', () => {
    expect(parsePassages(interleaf, 'Daniel 13:5')[0]).toMatchObject({ book: 'Daniel', chapter: 13, endChapter: 13 });
    expect(parsePassages(interleaf, 'Exodus 6:28-7:7')[0]).toMatchObject({
      chapter: 6, verse: 28, endChapter: 7, endVerse: 7,
    });
  });

  it('addresses the last verse of every chapter in the 66 books', () => {
    const missing = bibleChapters
      .map(({ book, chapter, endVerse }) => `${book} ${chapter}:${endVerse}`)
      .filter((reference) => refsOf(reference).length !== 1);
    expect(missing).toEqual([]);
  });

  it('only ever returns refs Interleaf accepts for the deuterocanon', () => {
    const refs = deuterocanonChapters.flatMap(({ book, chapter, endVerse }) =>
      refsOf(`${book} ${chapter}`).concat(refsOf(`${book} ${chapter}:${endVerse}`)),
    );
    expect(refs.length).toBeGreaterThan(100);
    expect(refs.filter((ref) => interleaf.parseRef(ref)?.canonical !== ref)).toEqual([]);
  });
});

describe('buildLeafDocument', () => {
  it('writes notes, highlights, links and reading dates under their passages', async () => {
    const { content, summary } = await build({
      author: 'Ana Pérez',
      notes: [
        note({
          title: 'No condemnation',
          labels: [mine('Sunday Notes'), mine('grace')],
          html: `<p>A verdict in ${pill('Romans 8:1')}, answering ${pill('Romans 7:24-25')}.</p><ul><li><p>Verdict <strong>first</strong></p></li><li><p>Then how to live</p></li></ul>`,
        }),
        note({ title: 'Exodus 5:1', html: `<p>${pill('Exodus 7:16')} ${pill('Exodus 8:1')}</p>` }),
      ],
      highlights: [
        highlight({ phrase: 'no “condemnation"', accent: 'skyBlue', annotation: 'Hangs here.' }),
        highlight({}),
      ],
      readings: [
        { book: 'Romans', chapter: 8, translation: 'ESV', date: '2026-12-20' },
        { book: 'Romans', chapter: 8, translation: 'ESV', date: '2026-12-19' },
        { book: 'Romans', chapter: 8, translation: 'NLT', date: '2026-12-20' },
      ],
    });
    expect(content).toMatchInlineSnapshot(`
      "title "Harvous notes"
      v11n eng
      by human:"Ana Pérez"
      date 2026-12-21

      @EXO.5.1
        xref -> EXO.7.16, EXO.8.1 [via source:harvous, date 2026-12-14]

      @ROM.8
        read 2026-12-19, 2026-12-20

      @ROM.8.1
        mark blue "no “condemnation\\"" [via source:harvous, date 2026-12-15, tr ESV]
        mark gold [via source:harvous, date 2026-12-15]
        note: #grace #sunday-notes [via source:harvous, date 2026-12-14]
          **No condemnation**

          A verdict in Romans 8:1, answering [[ROM.7.24-25]].

          - Verdict **first**
          - Then how to live
        note: [via source:harvous, date 2026-12-15]
          Hangs here.
      "
    `);
    expect(summary).toEqual({
      notes: 2, highlights: 2,
      leftOut: { noVerse: 0, locked: 0, verseOnly: 0, highlights: 0, duplicates: 0, tags: 0 },
    });
  });

  it('counts what it leaves out, and never writes a locked note or anything made in one', async () => {
    const { content, summary } = await build({
      notes: [
        note({ id: 'a', title: 'Prayer for the week', html: '<p>Patience with the kids.</p>' }),
        note({ id: 'b', title: 'Secret about John 3:16', html: 'q83vEjRWeJA=', locked: true }),
      ],
      highlights: [
        highlight({ parentNoteId: 'b', annotation: 'from the locked note' }),
        highlight({ kind: 'miniNote', parentNoteId: 'b', annotation: 'also locked' }),
        highlight({ scriptureReference: 'Sirach 1:35' }),
      ],
    });
    expect(kinds(content)).toEqual([]);
    expect(content).not.toMatch(/Secret|locked/);
    expect(summary.leftOut).toMatchObject({ noVerse: 1, locked: 1, verseOnly: 0, highlights: 2 });
  });

  it('files a note by its title first, then its pills, then plain text', async () => {
    const { content } = await build({
      notes: [
        note({ title: 'Psalm 23', html: `<p>one ${pill('John 10:11')}</p>` }),
        note({ title: 'Shepherd', html: `<p>two ${pill('John 10:11')}</p>` }),
        note({ title: 'Typed', html: '<p>three, see Micah 6:8</p>' }),
        // Past `.leaf`'s last verse of the chapter, so the chapter holds it.
        note({ title: 'Sirach 1:35', html: '<p>four</p>' }),
      ],
    });
    expect(content.match(/^@.*$/gm)).toEqual(['@PSA.23', '@MIC.6.8', '@JHN.10.11', '@SIR.1']);
  });
});

describe('links', () => {
  it.each([
    ['a range the pill cut short', `<p>See ${pill('Romans 5:1')}-11 too</p>`, 'See [[ROM.5.1-11]] too'],
    ['plain text', '<p>As John 3:16, Romans 8:28 and Ephesians 2 say</p>', 'As [[JHN.3.16]], [[ROM.8.28]] and [[EPH.2]] say'],
    ['a chapter beside one of its verses', '<p>Read Ephesians 2, then Ephesians 2:8.</p>', 'Read [[EPH.2]], then [[EPH.2.8]].'],
    ['a pill glued to its neighbours', `<p>the classroom.${pill('Psalm 62:8')}Then</p>`, 'the classroom. [[PSA.62.8]] Then'],
    ['spaces before a pill', `<p>     ${pill('Genesis 1:1-2')} opens</p>`, '[[GEN.1.1-2]] opens'],
    ['a pill in brackets', `<p>God acts (${pill('Isaiah 9:7')}).</p>`, 'God acts ([[ISA.9.7]]).'],
    ['a split passage', `<p>In ${pill('Matthew 26:6-13,17-30')} he eats</p>`, 'In [[MAT.26.6-13]], [[MAT.26.17-30]] he eats'],
    ['its own passage, mid-sentence', `<p>Here ${pill('Romans 8:1')} turns</p>`, 'Here Romans 8:1 turns'],
    ['its own passage, alone on a line', `<p>${pill('Romans 8:1')}</p><p>It turns</p>`, 'It turns'],
  ])('%s', async (_name, html, expected) => {
    expect(await prose(html)).toBe(expected);
  });

  it('makes a note of nothing but passages into cross-references', async () => {
    const { content } = await build({
      notes: [note({ title: 'Exodus 17:1-3', html: `<p>${pill('Exodus 17:1-3')}</p><ul><li>${pill('Numbers 20:2')}</li><li>Psalm 95:8</li></ul>` })],
    });
    expect(kinds(content)).toEqual(['xref', 'xref']);
    expect(content).toContain('@EXO.17.1-3\n  xref -> NUM.20.2, PSA.95.8 [');
  });
});

describe('prose', () => {
  it.each([
    ['headings', '<h2>What I see</h2><p>x</p><h3>So what</h3><p>y</p>', '**What I see**\n\nx\n\n**So what**\n\ny'],
    ['a link', '<p>From <a href="https://a.co/x?y=1">the site</a>.</p>', 'From the site (https://a.co/x?y=1).'],
    ['a bare link', '<p><a href="https://a.co/x">https://a.co/x</a></p>', 'https://a.co/x'],
    ['an in-app link', '<p><a href="/note_1">My note</a> says</p>', 'My note says'],
    ['a quote', '<blockquote><p>Wait well.</p></blockquote><p>x</p>', 'Wait well.\n\nx'],
    ['a numbered list', '<ol><li><p>one</p></li><li><p>two</p></li></ol>', '- 1. one\n- 2. two'],
    ['nested bullets', '<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>', '- a\n  - b'],
    ['emphasis', '<p><em>a</em> and <strong>b</strong></p>', '*a* and **b**'],
    ['typed Markdown', '<p>## Heading</p><p>&gt; quoted</p>', '**Heading**\n\nquoted'],
    ['verse numbers', '<p>x</p><p><sup>1</sup>The Lord is <sup>2</sup>He makes</p>', 'x\n\n1 The Lord is 2 He makes'],
    ['glued verse numbers', '<p>x 1The Lord</p>', 'x 1 The Lord'],
  ])('%s', async (_name, html, expected) => {
    expect(await prose(html)).toBe(expected);
  });

  it('keeps a title that says something, once, and drops one that is a date or the passage', async () => {
    const html = `<h2>Hope</h2><p>x ${pill('Romans 8:1')}</p>`;
    expect(await prose(html, { title: 'Hope' })).toBe('**Hope**\n\nx Romans 8:1');
    expect(await prose('<p>x Romans 8:1</p>', { title: 'August 9, 2026' })).toBe('x Romans 8:1');
    expect(await prose('<p>x Romans 8:1</p>', { title: 'Sunday, August 9, 2026' })).toBe('x Romans 8:1');
    expect(await prose('<p>x</p>', { title: 'Romans 8:1' })).toBe('x');
  });

  it('drops the pasted passage and keeps what the reader wrote', async () => {
    const bible = { 'ROM.8.1': [['There is now no condemnation'], ['So now there is no condemnation']] };
    expect(
      await prose('<blockquote><p><sup>1</sup>So now there is no condemnation (NLT)</p></blockquote><p>Mine.</p>', {}, bible),
    ).toBe('Mine.');
    expect(await prose('<p>“So now there is no condemnation” changes me</p>', {}, bible)).toContain('changes me');
  });

  it('leaves the Bible text out of scripture notes', async () => {
    const scripture = { reference: 'John 3:16', originalText: 'For God so loved the world' };
    const { content, summary } = await build({
      notes: [
        note({ id: 'a', title: 'John 3:16', html: '<p><sup>16</sup> For God so loved the world</p>', scripture }),
        note({ id: 'b', title: 'John 3:16', html: 'For God so loved the world', scripture, addedByHarvous: true }),
        note({ id: 'c', title: 'John 3:16', html: 'For God so loved the world', scripture }),
        note({ id: 'd', title: 'John 3:16', html: '<p>He gave.</p>', scripture }),
      ],
      highlights: [
        highlight({ kind: 'miniNote', parentNoteId: 'c', anchorText: 'so loved', annotation: 'Bring to group.\nTwice.' }),
      ],
    });
    expect(content).not.toContain('For God');
    expect(content).toContain('- On “so loved”: Bring to group. Twice.');
    expect(content).toContain('He gave.');
    expect(summary).toMatchObject({ notes: 2, leftOut: { verseOnly: 1 } });
  });

  it('survives text that looks like the format itself', async () => {
    const { content } = await build({
      author: '"Quotes" O\'Neil, Jr.',
      notes: [
        note({
          title: 'Romans 8:1 [draft] "x" \\',
          html: '<pre><code>:::\n@GEN.1\nmark gold\n:::</code></pre><h2>note: hi</h2><p>[tr ESV] #tag [[nope]] a_b*c\u0007<br>next\u00a0line</p><p><img src="/x.png"></p>',
        }),
      ],
      highlights: [highlight({ phrase: 'a \\ "b"\n c' }), highlight({ accent: 'neutral', translation: 'e s v' })],
    });
    expect(kinds(content).sort()).toEqual(['mark', 'mark', 'note']);
    expect(content).toContain('[tr ESV] #tag');
  });
});

describe('tags', () => {
  const tagsOf = async (labels: LeafLabel[], html = '<p>x</p>') => {
    const { content, summary } = await build({ notes: [note({ title: 'Romans 8:28', html, labels })] });
    const [written] = interleaf.parse(content).artifacts;
    expect(content).not.toContain('Tags:');
    return { tags: 'tags' in written ? written.tags : null, lost: summary.leftOut.tags };
  };

  it('drops the book names Harvous adds, and names found only in a linked verse', async () => {
    const labels = [auto('Romans', 'book'), auto('1 Samuel', 'book'), auto('Jehoiachin', 'character'), auto('Hope', 'spiritual')];
    expect((await tagsOf(labels)).tags).toEqual(['#hope']);
    expect((await tagsOf([auto('Paul', 'character')], '<p>Paul is sure of it</p>')).tags).toEqual(['#paul']);
  });

  it('keeps every tag the reader chose that the format can spell, and counts the rest', async () => {
    expect(await tagsOf([mine('Romans'), mine("God's Word!"), mine('Café')])).toEqual({
      tags: ['#cafe', '#gods-word', '#romans'], lost: 0,
    });
    expect(await tagsOf([mine('은혜'), mine('grace')])).toEqual({ tags: ['#grace'], lost: 1 });
  });
});

describe('highlights', () => {
  it('names a translation only beside quoted words', async () => {
    const { content } = await build({
      highlights: [highlight({ translation: 'NLT' }), highlight({ translation: 'NLT', phrase: 'hate the light' })],
    });
    const [whole, words] = interleaf.parse(content).artifacts.map((a) => a as { quote: string | null; tr: string | null })
      .sort((a, b) => Number(Boolean(a.quote)) - Number(Boolean(b.quote)));
    expect(whole).toMatchObject({ quote: null, tr: null });
    expect(words).toMatchObject({ quote: 'hate the light', tr: 'NLT' });
  });

  it('marks both halves of a split passage once, however many places it was made', async () => {
    const { content } = await build({
      highlights: [
        highlight({ scriptureReference: 'Romans 8:1,3' }),
        highlight({ scriptureReference: 'Romans 8:1,3', parentNoteId: 'note_1' }),
        highlight({ scriptureReference: 'Romans 8:1,3', phrase: 'law' }),
      ],
    });
    expect(content.match(/^@.*$/gm)).toEqual(['@ROM.8.1', '@ROM.8.1-3', '@ROM.8.3']);
    expect(kinds(content)).toEqual(['mark', 'mark', 'mark']);
  });
});

describe('who wrote it, and once', () => {
  const plan = { harvous: true } as const;
  const actors = (content: string) => interleaf.parse(content).artifacts.map((a) => [a.blame.by, a.blame.via ?? null]);

  it('credits Harvous for its own writing and the reader for what they added to it', async () => {
    const { content } = await build({
      notes: [note({ id: 'p', title: 'Week 1', html: `<p>Hope, ${pill('Isaiah 9:1-7')}</p>`, writtenBy: plan })],
      highlights: [highlight({ kind: 'miniNote', parentNoteId: 'p', anchorText: 'Hope', annotation: 'My answer' })],
    });
    expect(actors(content)).toEqual(expect.arrayContaining([['source:harvous', null], ['human:Ana', 'source:harvous']]));
    const harvous = interleaf.parse(content).artifacts.find((a) => a.blame.by === 'source:harvous');
    expect((harvous as { text: string }).text).not.toContain('My answer');
  });

  it('credits another person for a note that was copied from them', async () => {
    const notes = [{ name: 'Sam (Lee)' }, { name: '' }].map((writtenBy) =>
      note({ title: 'Romans 8:1', html: '<p>theirs</p>', writtenBy }),
    );
    expect(actors((await build({ notes })).content).map(([by]) => by).sort()).toEqual(['human:Sam Lee', 'human:unknown']);
  });

  it('keeps the newest copy of a plan, and an older one the reader changed', async () => {
    const step = (createdAt: number, text: string, over: Partial<LeafNoteInput> = {}) =>
      note({ title: 'Isaiah 9:1-7', html: `<p>${text}</p>`, writtenBy: plan, copiedFrom: 'plan:1', createdAt, ...over });
    const { content, summary } = await build({ notes: [step(1, 'first draft'), step(2, 'second draft')] });
    expect(content).not.toContain('first draft');
    expect(content).toContain('second draft');
    expect(summary).toMatchObject({ notes: 1, leftOut: { duplicates: 1 } });

    const edited = await build({ notes: [step(1, 'with my words', { editedSinceCreated: true }), step(2, 'second draft')] });
    expect(edited.summary).toMatchObject({ notes: 2, leftOut: { duplicates: 0 } });
  });

  it('writes identical notes at one passage once', async () => {
    const same = () => note({ title: '2 Timothy 1:6', html: '<p>Fan into flame</p>' });
    const { summary } = await build({ notes: [same(), same(), note({ title: 'Romans 8:1', html: '<p>Fan into flame</p>' })] });
    expect(summary).toMatchObject({ notes: 2, leftOut: { duplicates: 1 } });
  });

  it.each([
    ['', 'human:me'],
    ['🌿', 'human:me'],
    ['Derek', 'human:Derek'],
    ['Ana (Pérez) 🌿', 'human:"Ana Pérez"'],
    ['은혜 김', 'human:"은혜 김"'],
    ["J. O'Neil, Jr.", `human:"J. O'Neil, Jr."`],
    ['J.R', 'human:J.R'],
    // Decomposed, as a Mac types it.
    ['Jose\u0301', 'human:"Jos\u00e9"'],
    ['नेहा', 'human:"नेहा"'],
  ])('signs an empty file by %j', async (author, actor) => {
    expect((await build({ author })).content).toContain(`by ${actor}\n`);
  });
});

describe('a Harvous plan', () => {
  const folder = 'docs/advent-2026-study-plan/notes';
  it.each(readdirSync(folder))('%s comes out as clean prose', async (file) => {
    const { content } = await build({
      notes: [note({ title: 'Advent', html: readFileSync(`${folder}/${file}`, 'utf8'), writtenBy: { harvous: true } })],
    });
    expect(interleaf.parse(content).artifacts[0].blame.by).toBe('source:harvous');
    expect(content).not.toMatch(/^\s*(?:#{1,6} |>)|\]\(|\]\][\p{L}\p{N}]|\]\][-–]\d/mu);
  });
});
