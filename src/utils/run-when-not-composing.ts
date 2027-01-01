import type { EditorView } from '@tiptap/pm/view';

/**
 * ProseMirror flushes and closes a composition 20ms after `compositionend`; an edit dispatched
 * before that still lands on the keyboard's half-committed text.
 */
const COMPOSITION_SETTLE_MS = 30;

/**
 * Run an automatic edit now, or once the soft keyboard has finished the word it is composing.
 *
 * Android keyboards type every word as a composition: the text on screen belongs to the keyboard
 * until the word is committed. Rewriting it from script in the meantime (capitalising the first
 * letter, committing a scripture draft) makes the keyboard insert its own copy again, which is
 * where doubled letters like "Wwhenever" came from. iOS types Latin text without composing, so
 * there this runs straight away.
 *
 * Returns a cancel function. Callers that can be asked twice should cancel the earlier request.
 */
export function runWhenNotComposing(view: EditorView, run: () => void): () => void {
  if (!view.composing) {
    run();
    return () => {};
  }
  const dom = view.dom;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    dom.removeEventListener('compositionend', onEnd);
    if (timer != null) clearTimeout(timer);
    timer = null;
  };
  const onEnd = () => {
    if (timer != null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (view.isDestroyed) {
        stop();
        return;
      }
      // The next word already started: wait for that one instead.
      if (view.composing) return;
      stop();
      run();
    }, COMPOSITION_SETTLE_MS);
  };
  dom.addEventListener('compositionend', onEnd);
  return stop;
}
