import type { Editor } from '@tiptap/core';

/**
 * Put a saved note into the editor. Loading isn't something the person did, so Undo must not take it
 * back: it used to, and pressing Undo on a note just opened left the note empty, and then saved it.
 */
export function setLoadedContent(editor: Editor, html: string): void {
  editor.chain().setMeta('addToHistory', false).setContent(html, { emitUpdate: false }).run();
}
