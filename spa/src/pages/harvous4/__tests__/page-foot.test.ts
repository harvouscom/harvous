import { describe, expect, it } from 'vitest';
import { pageDate, savedWhen, whoCanRead, writtenOn } from '../page-foot';

const now = new Date(2027, 0, 1, 16, 0);
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h, 5);
const space = (title: string, more = {}) => ({ id: title, title, ...more }) as never;

describe('the foot of a page', () => {
  it('says when in plain words', () => {
    expect(savedWhen(new Date(now.getTime() - 30_000), now)).toBe('Saved just now');
    expect(savedWhen(at(2027, 0, 1), now)).toBe('Saved today, 9:05 AM');
    expect(savedWhen(at(2026, 11, 31, 23), now)).toBe('Saved yesterday');
    expect(savedWhen(at(2026, 11, 20), now)).toBe('Saved December 20, 2026');
    expect(writtenOn(at(2027, 0, 1), now)).toBe('Written January 1');
    expect(pageDate(at(2026, 11, 31), now)).toBe('Thursday, December 31, 2026');
    expect(pageDate(null, now)).toBe('Friday, January 1');
  });

  it('says who can read it, and never that a shared page is private', () => {
    expect(whoCanRead({ spaces: [], isPublic: false }, true, null).title).toBe('Only you can read this');
    expect(whoCanRead({ spaces: [], isPublic: true }, true, null).title).toBe('Anyone with the link can read this');
    expect(whoCanRead({ spaces: [space('James')], isPublic: false }, true, null)).toMatchObject({
      title: 'James can read this', line: 'Only you can change it',
    });
    expect(whoCanRead({ spaces: [space('A'), space('B', { coEditEnabled: true })], isPublic: false }, true, null)).toMatchObject({
      title: '2 groups can read this', line: 'They can write on it too',
    });
    expect(whoCanRead({ spaces: [], isPublic: false }, false, 'Sarah').title).toBe('Sarah wrote this');
  });
});
