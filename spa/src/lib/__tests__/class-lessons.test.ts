import { describe, expect, it } from 'vitest';
import { currentLessonId, isMissedLesson, lessonDateLabel } from '../class-lessons';
import { sequenceStepLabel } from '../../hooks/queries/useSpaceGroupThreads';

const order = ['a', 'b', 'c'];
const dates = { a: '2027-01-10', b: '2027-01-17', c: '2027-01-24' };

describe('currentLessonId', () => {
  it('is the first lesson before the class starts', () => {
    expect(currentLessonId(order, dates, '2027-01-05')).toBe('a');
  });
  it('holds through the day itself and moves on the day after', () => {
    expect(currentLessonId(order, dates, '2027-01-17')).toBe('b');
    expect(currentLessonId(order, dates, '2027-01-18')).toBe('c');
  });
  it('stays on the last lesson once the class is over', () => {
    expect(currentLessonId(order, dates, '2027-03-01')).toBe('c');
  });
  it('waits when a week is skipped by moving the dates', () => {
    const moved = { a: '2027-01-10', b: '2027-01-24', c: '2027-01-31' };
    expect(currentLessonId(order, moved, '2027-01-18')).toBe('b');
  });
  it('goes by date when the steps were arranged differently', () => {
    expect(currentLessonId(['c', 'a', 'b'], dates, '2027-01-12')).toBe('b');
  });
  it('ignores a page with no date, such as a note a member added', () => {
    expect(currentLessonId([...order, 'extra'], dates, '2027-03-01')).toBe('c');
  });
  it('says nothing for a plan with no dates, so the leader marker decides', () => {
    expect(currentLessonId(order, {}, '2027-01-12')).toBeNull();
  });
});

describe('isMissedLesson', () => {
  it('is only a past lesson the viewer never opened', () => {
    expect(isMissedLesson('2027-01-10', false, '2027-01-11')).toBe(true);
    expect(isMissedLesson('2027-01-10', true, '2027-01-11')).toBe(false);
    expect(isMissedLesson('2027-01-10', false, '2027-01-10')).toBe(false);
    expect(isMissedLesson(undefined, false, '2027-01-11')).toBe(false);
  });
});

it('names the day without shifting it across time zones', () => {
  expect(lessonDateLabel('2027-01-17')).toBe('Sun, Jan 17');
});

it('labels a dated plan by lesson in the thread list', () => {
  const plan = { mode: 'sequence', sequenceCurrentIndex: 1, sequenceTotal: 3 };
  expect(sequenceStepLabel(plan)).toBe('Step 1 of 3');
  const past = { a: '2020-01-05', b: '2099-01-04', c: '2099-01-11' };
  expect(sequenceStepLabel({ ...plan, lessons: { orderedNoteIds: order, dates: past } })).toBe('Lesson 2 of 3');
});
