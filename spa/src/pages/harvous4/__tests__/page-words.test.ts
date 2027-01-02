import { describe, expect, it } from 'vitest';
import { pageLines } from '../open-notebook';
import { whoReads } from '../page-foot';

describe('the start of a page', () => {
  it('reads one line per paragraph, once each, lists included', () => {
    expect(pageLines('<h2>What an heir has</h2><p>The  house.</p><p></p><ul><li><p>Chosen</p></li><li><p>Kept</p></li></ul>', 'Heirs'))
      .toEqual(['What an heir has', 'The house.', 'Chosen', 'Kept']);
  });
  it('does not say the title twice', () => {
    expect(pageLines('<p>Ruth stays</p><p>She could have gone.</p>', 'Ruth stays')).toEqual(['She could have gone.']);
    expect(pageLines('<p>Ruth stays with Naomi.</p>', 'Ruth stays')).toEqual(['Ruth stays with Naomi.']);
  });
  it('stops where the page would end, and has nothing to say about an empty one', () => {
    expect(pageLines('<p>a</p>'.repeat(40), 'x', 5)).toHaveLength(5);
    expect(pageLines(null, 'x')).toEqual([]);
  });
});

describe('who can read a page', () => {
  const page = {} as Parameters<typeof whoReads>[0];
  it('goes by where an unsaved page is about to be saved', () => {
    expect(whoReads(page, true, true, null, { label: 'Living by the Spirit', isHome: false }))
      .toEqual({ shared: true, title: 'Living by the Spirit can read this', line: 'Once it is saved' });
    expect(whoReads(page, true, true, null, { label: 'My Home', isHome: true }).shared).toBe(false);
  });
});
