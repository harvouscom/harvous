import { describe, expect, it } from 'vitest';
import {
  decideServerBody,
  followOwnNoteVersionSteps,
  recordOwnNoteVersionStep,
  sameNoteBody,
} from '../note-body-base';

const OLD = { title: 'T', content: '<p>Old text.</p>' };
const NEW = { title: 'T', content: '<p>Newer text.</p>' };

describe('own version steps', () => {
  it('follows only the steps this page took', () => {
    recordOwnNoteVersionStep('note_a', 1, 2);
    recordOwnNoteVersionStep('note_a', 2, 3);
    expect(followOwnNoteVersionSteps('note_a', 1)).toBe(3);
    // 4 came from somewhere else: base 3 stays 3.
    recordOwnNoteVersionStep('note_a', 4, 5);
    expect(followOwnNoteVersionSteps('note_a', 1)).toBe(3);
    expect(followOwnNoteVersionSteps('note_b', 1)).toBe(1);
  });

  it('ignores saves that did not move the version', () => {
    recordOwnNoteVersionStep('note_c', 2, 2);
    recordOwnNoteVersionStep('note_c', undefined, 3);
    expect(followOwnNoteVersionSteps('note_c', 2)).toBe(2);
  });
});

describe('sameNoteBody', () => {
  it('sees through server rewriting', () => {
    expect(
      sameNoteBody(
        '<p>hello John 3:16</p>',
        '<p>Hello <span data-scripture-reference="John 3:16">John 3:16</span></p>',
      ),
    ).toBe(true);
  });

  it('notices different words and different pictures', () => {
    expect(sameNoteBody(OLD.content, NEW.content)).toBe(false);
    expect(sameNoteBody('<p>a</p>', '<p>a</p><img src="x.png">')).toBe(false);
  });
});

describe('decideServerBody', () => {
  const base = { live: OLD, known: [OLD], baseVersion: 1, hasUnsavedText: false };

  it('shows newer text when nothing here is unsaved', () => {
    expect(decideServerBody({ ...base, incoming: { ...NEW, version: 2 } })).toBe('adopt');
  });

  it('holds the old base under unsaved text, so the save is refused', () => {
    expect(
      decideServerBody({
        ...base,
        live: { title: 'T', content: '<p>Old text. And more</p>' },
        hasUnsavedText: true,
        incoming: { ...NEW, version: 2 },
      }),
    ).toBe('hold');
  });

  it('advances under unsaved text when the newer version is our own words', () => {
    expect(
      decideServerBody({
        ...base,
        live: { title: 'T', content: '<p>Old text. And more</p>' },
        hasUnsavedText: true,
        incoming: { ...OLD, version: 2 },
      }),
    ).toBe('advance');
  });

  it('never goes back to an older body', () => {
    expect(
      decideServerBody({ ...base, baseVersion: 3, incoming: { ...NEW, version: 2 } }),
    ).toBe('advance');
  });
});
