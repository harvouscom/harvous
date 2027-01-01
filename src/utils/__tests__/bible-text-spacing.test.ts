import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { respaceFromSource, stripBollsHtml, wordKey } from '../../../scripts/respace-bible-from-bolls';
import { hasFootnoteMarkers } from '../strip-footnote-markers';

type Verse = { book: string; chapter: number; verse: number; text: string };
const load = (id: string): Verse[] =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../server/data/bibles/${id}.json`), 'utf-8'));
const text = (id: string, book: string, chapter: number, verse: number) =>
  load(id).find((v) => v.book === book && v.chapter === chapter && v.verse === verse)?.text;

describe('respaceFromSource', () => {
  it('restores the space a stripped <br> took out', () => {
    const source = stripBollsHtml('to be released<br>and prisoners will be freed.<br>');
    expect(respaceFromSource('to be releasedand prisoners will be freed.', source)).toBe(
      'to be released and prisoners will be freed.',
    );
  });

  it('never changes letters: a verse that differs from the source is left alone', () => {
    expect(respaceFromSource('the earth was voidand dark', 'the sky was void and dark')).toBeNull();
  });

  it('leaves a word Bolls split with a tag, like small-cap LORD, joined', () => {
    const source = stripBollsHtml('the L<span>ORD</span> is my shepherd');
    expect(respaceFromSource('the LORD is my shepherd', source, new Set(['lord']))).toBe('the LORD is my shepherd');
  });

  it('keeps local capitalisation and apostrophes', () => {
    expect(respaceFromSource('the Lord’s house', "the LORD's house")).toBe('the Lord’s house');
  });

  it('does not open a gap before closing punctuation or inside a quote', () => {
    expect(respaceFromSource('He said, “Come.”And', 'He said, “Come.” And')).toBe('He said, “Come.” And');
    expect(respaceFromSource('word, next', 'word , next')).toBe('word, next');
  });

  it('restores dashes in list verses only when asked', () => {
    expect(respaceFromSource('Simeon59,300', '[22-23] Simeon — 59,300')).toBeNull();
    expect(respaceFromSource('Simeon59,300', '[22-23] Simeon — 59,300', new Set(), { restoreDashes: true })).toBe(
      'Simeon — 59,300',
    );
  });

  it('keys known words case- and apostrophe-insensitively', () => {
    expect(wordKey('Lord’s')).toBe("lord's");
  });
});

describe('Bible JSON spacing', () => {
  it.each([
    ['NLT', 'Isaiah', 61, 1, 'released and prisoners'],
    ['ESV', 'Genesis', 2, 23, 'bone of my bones and flesh of my flesh'],
    ['NIV', 'Genesis', 3, 14, 'belly and you will eat dust all the days'],
    ['MSG', 'Genesis', 1, 4, 'good and separated light from dark'],
    ['BSB', 'Zechariah', 9, 13, 'My bow and fit it'],
    ['NIV', 'Ezekiel', 19, 7, 'strongholds and devastated'],
    ['NLT', 'Numbers', 1, 22, 'Simeon — 59,300'],
    ['AMP', 'John', 6, 10, 'about 5,000'],
  ])('%s %s %i:%i reads with its spaces', (id, book, chapter, verse, expected) => {
    expect(text(id, book, chapter, verse)).toContain(expected);
  });

  // NABRE and DRB are printed in Hebrew and Vulgate numbering and renumbered on import
  // (server/data/versification/remap.mjs), so a reference means the same verse in every translation.
  it.each([
    ['NABRE', 'Psalms', 51, 10, 'clean heart'],
    ['DRB', 'Psalms', 51, 10, 'clean heart'],
    ['NABRE', 'Psalms', 23, 1, 'my shepherd'],
    ['DRB', 'Psalms', 23, 1, 'ruleth me'],
    ['NABRE', 'Joel', 2, 28, 'pour out my spirit'],
    ['DRB', 'Joel', 2, 28, 'pour out my spirit'],
    ['NABRE', 'Malachi', 4, 5, 'Elijah'],
    ['DRB', 'Malachi', 4, 5, 'Elias'],
    ['NABRE', 'Daniel', 4, 1, 'Nebuchadnezzar'],
    ['DRB', 'Jonah', 1, 17, 'great fish'],
    ['NABRE', 'John', 7, 53, 'his own house'],
    ['DRB', '1 Thessalonians', 4, 17, 'taken up together'],
  ])('%s %s %i:%i is the same verse as in English Bibles', (id, book, chapter, verse, expected) => {
    expect(text(id, book, chapter, verse)).toContain(expected);
  });

  it('carries none of the source markup into the Catholic translations', () => {
    for (const id of ['NABRE', 'DRB']) {
      const leftovers = load(id).filter((v) => /<|\\|strong=|\[[A-Z]{1,3}\]|(^|\s)t\s/.test(v.text));
      expect(leftovers).toEqual([]);
    }
    expect(text('NABRE', 'Psalms', 51, 1)).toMatch(/^Have mercy on me/);
  });

  // The RSV-2CE and NRSV-CE are printed in English numbering; Bolls' copies carry section headings,
  // name accents and flattened additions (server/data/bibles/_catholic_edition_fixes.mjs).
  it.each([
    ['RSV2CE', 'Psalms', 51, 10, 'Create in me a clean heart'],
    ['NRSVCE', 'Psalms', 51, 10, 'Create in me a clean heart'],
    ['RSV2CE', 'Tobit', 1, 1, 'The book of the acts of Tobit'],
    ['NRSVCE', 'Tobit', 1, 1, 'the story of Tobit'],
    ['RSV2CE', 'Sirach', 1, 1, 'All wisdom comes from the Lord'],
    ['NRSVCE', 'Sirach', 1, 1, 'All wisdom is from the Lord'],
    ['RSV2CE', 'John', 3, 16, 'For God so loved the world'],
    ['NRSVCE', 'John', 3, 16, 'For God so loved the world'],
    ['RSV2CE', 'Esther', 11, 2, 'Mordecai the son of Jair'],
    ['NRSVCE', 'Esther', 16, 1, 'The following is a copy of this letter'],
    ['RSV2CE', 'Prayer of Azariah', 1, 1, 'walked about in the midst of the flames'],
    ['NRSVCE', 'Prayer of Azariah', 1, 1, 'walked around in the midst of the flames'],
    ['RSV2CE', '2 Chronicles', 20, 22, 'set an ambush'],
  ])('%s %s %i:%i is the same verse as in English Bibles', (id, book, chapter, verse, expected) => {
    expect(text(id, book, chapter, verse)).toContain(expected);
  });

  it('carries no headings, accents or verse numbers into the RSV-2CE and NRSV-CE', () => {
    for (const id of ['RSV2CE', 'NRSVCE']) {
      const leftovers = load(id).filter((v) => /<|′|(^|\s)\d{1,3}\s+[A-Z“]|[a-z][.!?;,][A-Z]|ADDITION/.test(v.text));
      expect(leftovers).toEqual([]);
    }
    expect(text('RSV2CE', 'Psalms', 3, 1)).toMatch(/^A Psalm of David, when he fled/);
    expect(text('RSV2CE', 'Daniel', 3, 1)).toMatch(/^King Nebuchadnezzar made an image of gold/);
    expect(text('RSV2CE', 'Sirach', 1, 1)).toBe('All wisdom comes from the Lord and is with him for ever.');
    expect(text('RSV2CE', 'Genesis', 28, 1)).toMatch(/^Then Isaac called Jacob/);
    expect(text('RSV2CE', '1 Samuel', 4, 1)).toBe(
      'And the word of Samuel came to all Israel. Now Israel went out to battle against the Philistines; they encamped at Ebenezer, and the Philistines encamped at Aphek.',
    );
    expect(text('RSV2CE', 'Esther', 1, 1)).toMatch(/^In the days of Ahasuerus, the Ahasuerus who reigned/);
    expect(text('NRSVCE', 'Mark', 16, 8)).not.toContain('SHORTER ENDING');
  });

  it('leaves the bracket-heavy translations’ brackets alone', () => {
    const count = (id: string) => load(id).reduce((n, v) => n + (v.text.match(/\[/g)?.length ?? 0), 0);
    expect(count('AMP')).toBe(21551);
    expect(count('NASB')).toBe(10229);
    // Mark 16:8, Mark 16:9 and John 7:52: the notes on the two passages early manuscripts lack.
    // It was 7,495 while the CSB still carried a "[4]" for every footnote it did not have.
    expect(count('CSB')).toBe(3);
  });

  it('carries no footnote numbers into any translation', () => {
    const ids = readdirSync(resolve(__dirname, '../../../server/data/bibles'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.replace(/\.json$/, ''));
    expect(ids).toContain('CSB');
    for (const id of ids) {
      expect(load(id).filter((v) => hasFootnoteMarkers(v.text)).map((v) => `${id} ${v.book} ${v.chapter}:${v.verse}`)).toEqual([]);
    }
  });

  it('leaves the CSB spaced as if the numbers had never been there', () => {
    expect(text('CSB', 'Philippians', 4, 13)).toBe('I am able to do all things through him who strengthens me.');
    expect(text('CSB', 'Genesis', 1, 1)).toBe('In the beginning God created the heavens and the earth.');
    expect(text('CSB', 'Exodus', 16, 36)).toBe('(They used a measure called an omer, which held two quarts.)');
    expect(text('CSB', 'Matthew', 10, 8)).toBe(
      'Heal the sick, raise the dead, cleanse those with leprosy, drive out demons. Freely you received, freely give.',
    );
    expect(text('CSB', 'Genesis', 19, 18)).toBe('But Lot said to them, “No, my lords — please.');
    expect(text('CSB', '1 Chronicles', 15, 4)).toBe('Then he gathered together the descendants of Aaron and the Levites:');
  });

  it('brackets the longer ending of Mark where it starts and ends', () => {
    expect(text('CSB', 'Mark', 16, 8)).toMatch(/afraid\. \[Some of the earliest mss conclude with 16:8\.\]$/);
    expect(text('CSB', 'Mark', 16, 9)).toMatch(/^\[Early on the first day of the week/);
    expect(text('CSB', 'Mark', 16, 20)).toMatch(/signs\.\]$/);
  });
});
