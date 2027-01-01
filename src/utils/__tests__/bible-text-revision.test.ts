import { describe, expect, it } from 'vitest';
import {
  BIBLE_TEXT_REVISION,
  bibleTextRevision,
  bibleTextRevisionTag,
  isCurrentBibleTextVersion,
  scriptureBookUrl,
} from '../bible-text-revision';

describe('bibleTextRevision', () => {
  it('is the shared revision unless a translation was corrected on its own', () => {
    expect(bibleTextRevision('NLT')).toBe(BIBLE_TEXT_REVISION);
    expect(bibleTextRevision('CSB')).toBeGreaterThan(BIBLE_TEXT_REVISION);
    expect(bibleTextRevision('csb')).toBe(bibleTextRevision('CSB'));
    expect(bibleTextRevisionTag('CSB')).toBe(`r${bibleTextRevision('CSB')}`);
  });
});

describe('isCurrentBibleTextVersion', () => {
  it('accepts a pack stored under its translation’s current revision', () => {
    expect(isCurrentBibleTextVersion(`NLT:31064:${bibleTextRevisionTag('NLT')}`)).toBe(true);
    expect(isCurrentBibleTextVersion(`CSB:31086:${bibleTextRevisionTag('CSB')}`)).toBe(true);
  });

  it('treats a CSB book stored before the footnote numbers came out as not stored', () => {
    expect(isCurrentBibleTextVersion(`CSB:31086:r${BIBLE_TEXT_REVISION}`)).toBe(false);
  });

  it('does not make other translations download again', () => {
    expect(isCurrentBibleTextVersion(`NLT:31064:r${BIBLE_TEXT_REVISION}`)).toBe(true);
    expect(isCurrentBibleTextVersion(`NLT:31064:r${bibleTextRevision('CSB')}`)).toBe(false);
  });

  it('refuses anything that is not a version', () => {
    expect(isCurrentBibleTextVersion(undefined)).toBe(false);
    expect(isCurrentBibleTextVersion('')).toBe(false);
    expect(isCurrentBibleTextVersion('NLT:31064')).toBe(false);
    expect(isCurrentBibleTextVersion(`r${BIBLE_TEXT_REVISION}`)).toBe(false);
  });
});

describe('scriptureBookUrl', () => {
  it('carries the translation’s own revision', () => {
    expect(scriptureBookUrl('Genesis', 'NLT')).toContain(`rev=${BIBLE_TEXT_REVISION}`);
    expect(scriptureBookUrl('Genesis', 'CSB')).toContain(`rev=${bibleTextRevision('CSB')}`);
  });
});
