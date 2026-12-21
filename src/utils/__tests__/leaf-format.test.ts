import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadInterleaf, type InterleafEngine } from 'interleaf';
import bibleChapters from '../../data/bible-chapters.json';
import deuterocanonChapters from '../../data/deuterocanon-chapters.json';
import {
  buildLeafDocument,
  referenceToLeafRefs,
  type LeafDocumentInput,
  type LeafHighlightInput,
  type LeafNoteInput,
} from '../leaf-format';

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

const note = (over: Partial<LeafNoteInput>): LeafNoteInput => ({
  id: 'note_1', title: null, html: '', locked: false, labels: [], date: '2026-12-14', ...over,
});
const highlight = (over: Partial<LeafHighlightInput>): LeafHighlightInput => ({
  kind: 'scriptureLink', parentNoteId: null, accent: 'warmAmber', scriptureReference: 'Romans 8:1',
  translation: 'ESV', phrase: null, anchorText: null, annotation: null, date: '2026-12-15', ...over,
});

/** Build, and hold the result to Interleaf's own parser: no diagnostics, and already formatted. */
function build(over: Partial<LeafDocumentInput>) {
  const built = buildLeafDocument({
    title: 'Harvous notes', author: 'Ana', date: '2026-12-21', notes: [], highlights: [], readings: [], ...over,
  });
  expect(interleaf.parse(built.content).diagnostics).toEqual([]);
  expect(interleaf.format(built.content).trimEnd()).toBe(built.content.trimEnd());
  return built;
}

describe('referenceToLeafRefs', () => {
  it.each([
    ['Romans 8:1', ['ROM.8.1']],
    ['Romans 8:1-4', ['ROM.8.1-4']],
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
    expect(referenceToLeafRefs(reference)).toEqual(expected);
  });

  it('addresses the last verse of every chapter somewhere Interleaf accepts', () => {
    const rejected: string[] = [];
    const missing: string[] = [];
    for (const { book, chapter, endVerse } of bibleChapters) {
      const refs = referenceToLeafRefs(`${book} ${chapter}:${endVerse}`);
      if (refs.length !== 1) missing.push(`${book} ${chapter}:${endVerse}`);
      for (const ref of refs) if (!interleaf.parseRef(ref)) rejected.push(ref);
    }
    for (const { book, chapter, endVerse } of deuterocanonChapters) {
      for (let verse = 1; verse <= endVerse; verse++) {
        for (const ref of referenceToLeafRefs(`${book} ${chapter}:${verse}`)) {
          if (!interleaf.parseRef(ref)) rejected.push(ref);
        }
      }
    }
    expect({ missing, rejected }).toEqual({ missing: [], rejected: [] });
  });
});

describe('buildLeafDocument', () => {
  it('writes a note, its tags, a highlight and reading dates under their passages', () => {
    const { content, summary } = build({
      author: 'Ana Pérez',
      notes: [
        note({
          title: 'No condemnation',
          labels: ['Sunday Notes', 'grace'],
          html: `<p>A verdict in ${pill('Romans 8:1')}, answering ${pill('Romans 7:24-25')}.</p><ul><li><p>Verdict <strong>first</strong></p></li><li><p>Then how to live</p></li></ul>`,
        }),
      ],
      highlights: [highlight({ phrase: 'no “condemnation"', accent: 'skyBlue', annotation: 'Hangs here.' })],
      readings: [
        { book: 'Romans', chapter: 8, translation: 'ESV', date: '2026-12-20' },
        { book: 'Romans', chapter: 8, translation: 'ESV', date: '2026-12-19' },
        { book: 'Romans', chapter: 8, translation: 'ESV', date: '2026-12-20' },
      ],
    });
    expect(content).toBe(`title "Harvous notes"
v11n eng
by human:"Ana Pérez"
date 2026-12-21

@ROM.8
  read 2026-12-19, 2026-12-20 [tr ESV]

@ROM.8.1
  mark blue "no “condemnation\\"" [date 2026-12-15, tr ESV]
  note: [date 2026-12-15]
    Hangs here.
  note: #grace #sunday-notes [date 2026-12-14]
    **No condemnation**

    A verdict in [[ROM.8.1]], answering [[ROM.7.24-25]].

    - Verdict **first**
    - Then how to live
`);
    expect(summary).toEqual({
      notes: 1, highlights: 1, leftOut: { noVerse: 0, locked: 0, verseOnly: 0, highlights: 0 },
    });
  });

  it('counts what it leaves out, and never writes a locked note or anything made in one', () => {
    const { content, summary } = build({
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
    expect(content).toBe('title "Harvous notes"\nv11n eng\nby human:Ana\ndate 2026-12-21\n');
    expect(summary.leftOut).toEqual({ noVerse: 1, locked: 1, verseOnly: 0, highlights: 2 });
  });

  it('leaves the Bible text out of scripture notes and keeps what the reader wrote', () => {
    const scripture = { reference: 'John 3:16', originalText: 'For God so loved the world' };
    const { content, summary } = build({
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
    expect(content).toContain('    - On “so loved”: Bring to group.\n      Twice.');
    expect(content).toContain('    He gave.');
    expect(content).not.toContain('**John 3:16**');
    expect(summary).toMatchObject({ notes: 2, leftOut: { verseOnly: 1 } });
  });

  it('files a note by its title first, then its pills, then plain text', () => {
    const { content } = build({
      notes: [
        note({ id: 'a', title: 'Psalm 23', html: `<p>one ${pill('John 10:11')}</p>` }),
        note({ id: 'b', title: 'Shepherd', html: `<p>two ${pill('John 10:11')}</p>` }),
        note({ id: 'c', title: 'Typed', html: '<p>three, see Micah 6:8</p>' }),
        // Past `.leaf`'s last verse of the chapter, so the chapter holds it.
        note({ id: 'd', title: 'Sirach 1:35', html: '<p>four</p>' }),
      ],
    });
    expect(content.match(/^@.*$/gm)).toEqual(['@PSA.23', '@MIC.6.8', '@JHN.10.11', '@SIR.1']);
  });

  it('survives text that looks like the format itself', () => {
    const { content } = build({
      author: '"Quotes" O\'Neil, Jr.',
      notes: [
        note({
          title: 'Romans 8:1 [draft] "x" \\',
          labels: ['은혜', '2026', "God's  Word!", ''],
          html: '<pre><code>:::\n@GEN.1\nmark gold\n:::</code></pre><h2>note: hi</h2><p>[tr ESV] #tag [[nope]] a_b*c\u0007<br>next\u00a0line</p><p><img src="/x.png"></p>',
        }),
      ],
      highlights: [highlight({ phrase: 'a \\ "b"\n c' }), highlight({ accent: 'neutral', translation: 'e s v' })],
    });
    expect(content).toContain('  note: #gods-word [date 2026-12-14]');
    expect(content).toContain('    Tags: 은혜, 2026');
    expect(content).toContain('    [tr ESV] #tag [[nope]] a_b*c\n    next line');
    expect(content).toContain('  mark gold "a \\\\ \\"b\\" c" [date 2026-12-15, tr ESV]');
    expect(content).toContain('  mark underline [date 2026-12-15]');
    expect(interleaf.parse(content).artifacts.length).toBe(3);
  });

  it('marks both halves of a split passage once, however many places it was made', () => {
    const { content } = build({
      highlights: [
        highlight({ scriptureReference: 'Romans 8:1,3' }),
        highlight({ scriptureReference: 'Romans 8:1,3', parentNoteId: 'note_1' }),
        highlight({ scriptureReference: 'Romans 8:1,3', phrase: 'law' }),
      ],
    });
    expect(content.split('\n\n').slice(1).join('\n').trim()).toBe(
      ['@ROM.8.1', '  mark gold [date 2026-12-15, tr ESV]', '@ROM.8.1-3', '  mark gold "law" [date 2026-12-15, tr ESV]',
       '@ROM.8.3', '  mark gold [date 2026-12-15, tr ESV]'].join('\n'),
    );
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
  ])('signs an empty file by %j', (author, actor) => {
    expect(build({ author }).content).toContain(`by ${actor}\n`);
  });
});
