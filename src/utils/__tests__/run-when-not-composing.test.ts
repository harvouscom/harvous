import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '@tiptap/pm/view';
import { runWhenNotComposing } from '../run-when-not-composing';

function fakeView(composing: boolean) {
  return { dom: document.createElement('div'), composing, isDestroyed: false };
}
type FakeView = ReturnType<typeof fakeView>;
const asView = (view: FakeView) => view as unknown as EditorView;

function endWord(view: FakeView) {
  view.composing = false;
  view.dom.dispatchEvent(new Event('compositionend'));
}

describe('runWhenNotComposing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs straight away when the keyboard is not composing', () => {
    const run = vi.fn();
    runWhenNotComposing(asView(fakeView(false)), run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits for the word to end, then runs once', () => {
    const view = fakeView(true);
    const run = vi.fn();
    runWhenNotComposing(asView(view), run);
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    endWord(view);
    vi.advanceTimersByTime(50);
    endWord(view);
    vi.advanceTimersByTime(50);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps waiting when the next word starts before the edit could land', () => {
    const view = fakeView(true);
    const run = vi.fn();
    runWhenNotComposing(asView(view), run);
    endWord(view);
    view.composing = true;
    vi.advanceTimersByTime(50);
    expect(run).not.toHaveBeenCalled();
    endWord(view);
    vi.advanceTimersByTime(50);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does nothing once cancelled or destroyed', () => {
    const cancelled = fakeView(true);
    const destroyed = fakeView(true);
    const run = vi.fn();
    runWhenNotComposing(asView(cancelled), run)();
    runWhenNotComposing(asView(destroyed), run);
    destroyed.isDestroyed = true;
    endWord(cancelled);
    endWord(destroyed);
    vi.advanceTimersByTime(50);
    expect(run).not.toHaveBeenCalled();
  });
});
