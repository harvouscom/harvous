import { describe, expect, it } from 'vitest';
import { inOrder, meetLine, openAt, passageStart, stopsFor, type Gathering } from '../open-notebook';

const now = new Date(2027, 0, 7, 10);
const on = (id: string, serviceDate: string, lesson?: string): Gathering => ({
  id, serviceDate, title: id, seriesTitle: null, reference: 'Romans 8', viewerNoteId: null, starter: null,
  serviceTime: '19:00', lesson: lesson ? { threadId: 't', noteId: lesson } : null,
});
const weeks = ['2026-12-31', '2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04', '2027-02-11']
  .map((date, i) => on(`g${i}`, date));

describe('an open notebook', () => {
  it('opens at the next time you meet, with the last one still beside it', () => {
    const { stops, current } = openAt(weeks, now);
    expect(current?.id).toBe('g1');
    expect(stops.map((s) => s.id)).toEqual(['g0', 'g1', 'g2', 'g3', 'g4']);
    expect(openAt([], now)).toEqual({ stops: [], current: null });
  });

  it('counts lessons only when the study gives them an order', () => {
    expect(stopsFor([on('a', '2027-01-07', 'n2')], ['n1', 'n2'])[0]).toMatchObject({ label: 'Lesson 2', short: '2' });
    expect(stopsFor([on('a', '2027-01-07', 'n9')], ['n1'])[0]).toMatchObject({ label: 'Jan 7', short: '7' });
  });

  it('says when you meet', () => {
    expect(meetLine(weeks[1], now)).toBe('You meet tonight at 7:00 PM');
    expect(meetLine(on('a', '2027-01-10'), now)).toBe('You meet Sunday at 7:00 PM');
    expect(meetLine(weeks[2], now)).toBe('You meet Thursday, January 14 at 7:00 PM');
    expect(meetLine(weeks[0], now)).toBe('You met Thursday, December 31');
  });

  it('finds where a reference starts', () => {
    expect(passageStart('Romans 8:12–17')).toEqual({ book: 'Romans', chapter: 8, verse: 12 });
    expect(passageStart('1 John 4')).toEqual({ book: '1 John', chapter: 4, verse: 1 });
    expect(passageStart('Psalm 23')).toMatchObject({ chapter: 23, verse: 1 });
    expect(passageStart('Welcome night')).toBeNull();
    expect(passageStart(null)).toBeNull();
  });

  it('keeps the order someone gave a Thread, with new pages last', () => {
    expect(inOrder([{ id: 'c' }, { id: 'a' }, { id: 'b' }], ['a', 'b']).map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });
});
