import { describe, expect, it } from 'vitest';
import { finishedInput } from '../finished-notebooks';

describe('finishing a notebook', () => {
  it('takes a date or null, and nothing else', () => {
    expect(finishedInput.safeParse({ notebookId: 'space_a', finishedAt: '2027-01-02T04:00:00.000Z' }).success).toBe(true);
    expect(finishedInput.safeParse({ notebookId: 'space_a', finishedAt: null }).success).toBe(true);
    for (const bad of [null, {}, { notebookId: ' ', finishedAt: null }, { notebookId: 'a', finishedAt: 'soon' }, { notebookId: 'a'.repeat(121), finishedAt: null }, { notebookId: 'a', finishedAt: null, userId: 'u2' }]) {
      expect(finishedInput.safeParse(bad).success).toBe(false);
    }
  });
});
