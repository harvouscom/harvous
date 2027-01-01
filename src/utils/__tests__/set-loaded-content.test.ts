// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { expect, it, vi } from 'vitest';
import { setLoadedContent } from '../set-loaded-content';

it('leaves nothing to undo on a note just opened, and only the typing after that', () => {
  const onUpdate = vi.fn();
  const editor = new Editor({ extensions: [StarterKit], content: '', onUpdate });
  setLoadedContent(editor, '<p>Saved</p>');
  expect(onUpdate).not.toHaveBeenCalled();
  expect(editor.can().undo()).toBe(false);
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' and more');
  expect(editor.getText()).toBe('Saved and more');
  editor.commands.undo();
  expect(editor.getText()).toBe('Saved');
  expect(editor.can().undo()).toBe(false);
  editor.destroy();
});
