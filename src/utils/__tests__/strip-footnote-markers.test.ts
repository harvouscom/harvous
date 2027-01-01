import { describe, expect, it } from 'vitest';
import {
  cleanVerseText,
  hasFootnoteMarkers,
  stripFootnoteMarkers,
  translationHasFootnoteMarkers,
} from '../strip-footnote-markers';

describe('stripFootnoteMarkers', () => {
  it('removes a marker between two words and leaves one space', () => {
    expect(stripFootnoteMarkers('I am able to do all things through him [4] who strengthens me.')).toBe(
      'I am able to do all things through him who strengthens me.',
    );
  });

  it('removes a marker that ends or opens the verse', () => {
    expect(stripFootnoteMarkers('In the beginning God created the heavens and the earth. [1]')).toBe(
      'In the beginning God created the heavens and the earth.',
    );
    expect(stripFootnoteMarkers('[4a] Then he gathered together the descendants of Aaron')).toBe(
      'Then he gathered together the descendants of Aaron',
    );
  });

  it('keeps the space a marker that touches the next word was standing in for', () => {
    expect(stripFootnoteMarkers('cleanse those with leprosy, [5]drive out demons.')).toBe(
      'cleanse those with leprosy, drive out demons.',
    );
  });

  it('leaves no space before closing punctuation or after an opening bracket', () => {
    expect(stripFootnoteMarkers('(an omer, which held two quarts. [9])')).toBe('(an omer, which held two quarts.)');
    expect(stripFootnoteMarkers('the ram of ordination [2]);')).toBe('the ram of ordination);');
    expect(stripFootnoteMarkers('he said, \u201c[3] Go up\u201d')).toBe('he said, \u201cGo up\u201d');
  });

  it('keeps a spaced dash spaced', () => {
    expect(stripFootnoteMarkers('\u201cNo, my lords [7] \u2014 please.')).toBe('\u201cNo, my lords \u2014 please.');
  });

  it('treats several markers in a row as one', () => {
    expect(stripFootnoteMarkers('his name [1] [2] is the LORD')).toBe('his name is the LORD');
  });

  it('leaves a bracketed note and ordinary numbers alone', () => {
    const note = '\u201cno prophet arises from Galilee.\u201d [The earliest mss do not include 7:53\u20138:11.] [10]';
    expect(stripFootnoteMarkers(note)).toBe(
      '\u201cno prophet arises from Galilee.\u201d [The earliest mss do not include 7:53\u20138:11.]',
    );
    expect(stripFootnoteMarkers('Adam was 130 years old [and] fathered a son')).toBe(
      'Adam was 130 years old [and] fathered a son',
    );
  });

  it('works on rendered verse HTML', () => {
    const html = '<p><sup class="verse-num">1</sup>the earth. [1] <sup class="verse-num">2</sup>Now the earth [2]</p>';
    expect(stripFootnoteMarkers(html)).toBe(
      '<p><sup class="verse-num">1</sup>the earth. <sup class="verse-num">2</sup>Now the earth</p>',
    );
  });

  it('returns clean text as the same string', () => {
    const clean = 'For God loved the world in this way';
    expect(stripFootnoteMarkers(clean)).toBe(clean);
    expect(hasFootnoteMarkers(clean)).toBe(false);
    expect(hasFootnoteMarkers('through him [4] who')).toBe(true);
  });
});

describe('cleanVerseText', () => {
  it('only touches the translations that carry markers', () => {
    expect(translationHasFootnoteMarkers('CSB')).toBe(true);
    expect(translationHasFootnoteMarkers('csb')).toBe(true);
    expect(translationHasFootnoteMarkers('AMP')).toBe(false);
    expect(translationHasFootnoteMarkers(undefined)).toBe(false);
    expect(cleanVerseText('through him [4] who', 'CSB')).toBe('through him who');
    expect(cleanVerseText('a bracketed [4] number', 'AMP')).toBe('a bracketed [4] number');
  });
});
