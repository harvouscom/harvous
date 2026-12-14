import { describe, expect, it } from 'vitest';
import { appendLineHtml } from '../PrototypeReviewAddLine';

describe('appendLineHtml', () => {
  it('adds the line after what was written, never rewriting it', () => {
    expect(appendLineHtml('<p>Abide in him.</p>', 'Fruit comes from staying.')).toBe(
      '<p>Abide in him.</p><p>Fruit comes from staying.</p>',
    );
  });

  it('starts a thought when there was none', () => {
    expect(appendLineHtml('', 'First thought')).toBe('<p>First thought</p>');
  });

  it('escapes what was typed and keeps one paragraph per line', () => {
    expect(appendLineHtml('<p>a</p>', '<b>x</b> & y\n\nsecond')).toBe(
      '<p>a</p><p>&lt;b&gt;x&lt;/b&gt; &amp; y</p><p>second</p>',
    );
  });
});
