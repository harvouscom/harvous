/**
 * One note, two tabs.
 *
 * Tab B holds an old copy of a note tab A has since saved. B must never send that old copy
 * labelled with the newest version (the server would accept it and A's writing would be gone),
 * and must not restore an old draft over newer text.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import CardFullEditable from '../CardFullEditable';
import { getNoteDraft, saveNoteDraft } from '@/utils/note-draft-store';
import { PROTO_FEEDBACK_TOAST_EVENT } from '@/utils/prototype-feedback-toast';

const OLD = '<p>Old text.</p>';
const NEW = '<p>Newer.</p>';

let noteId = '';
let seq = 0;
const onSave = vi.fn(
  async (_title: string, _content: string, _extras?: unknown, _options?: Record<string, unknown>) => ({}),
);
const toasts: { message: string; action?: { label: string; onAction?: () => void } }[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent).detail);

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Range.prototype.getClientRects ??= (() => []) as unknown as Range['getClientRects'];
  Range.prototype.getBoundingClientRect ??= (() => new DOMRect()) as Range['getBoundingClientRect'];
  document.elementFromPoint ??= () => null;
});

beforeEach(() => {
  noteId = `note_two_tabs_${seq++}`;
  localStorage.clear();
  onSave.mockClear();
  toasts.length = 0;
  window.addEventListener(PROTO_FEEDBACK_TOAST_EVENT, onToast);
});

afterEach(() => {
  cleanup();
  window.removeEventListener(PROTO_FEEDBACK_TOAST_EVENT, onToast);
});

type Server = { content: string; currentVersion?: number; contentVersion?: number };

async function openNote(initial: Server) {
  const queryClient = new QueryClient();
  const ui = (s: Server) => (
    <QueryClientProvider client={queryClient}>
      <CardFullEditable
        title="T"
        date=""
        noteId={noteId}
        noteType="default"
        content={s.content}
        currentVersion={s.currentVersion}
        contentVersion={s.contentVersion ?? s.currentVersion}
        isEditable
        onSave={onSave}
        editorChromeMode="prototypeNative"
        alwaysEditing
        prototypeBodyMountId={noteId}
      />
    </QueryClientProvider>
  );
  const view = render(ui(initial));
  await waitFor(() => expect(document.querySelector('.ProseMirror')).toBeTruthy());
  await settle(50);
  return {
    receive: (s: Server) => act(async () => view.rerender(ui(s))),
    text: () => document.querySelector('.ProseMirror')?.textContent,
    // The title, because the body only counts trusted input events as the user's own typing and
    // jsdom cannot make one. Both mark the note edited the same way.
    typeTitle: (title: string) =>
      act(async () => {
        fireEvent.change(document.querySelector('textarea[placeholder="Title"]')!, {
          target: { value: title },
        });
      }),
  };
}

const settle = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const saves = () => onSave.mock.calls.map((c) => ({ content: c[1], baseVersion: c[3]?.baseVersion }));

describe('one note open in two tabs', () => {
  it('shows the newer text, even when shorter, and saves nothing', async () => {
    const tab = await openNote({ content: OLD, contentVersion: 1 });
    await tab.receive({ content: NEW, currentVersion: 2 });
    await settle(900);
    expect(tab.text()).toBe('Newer.');
    expect(saves()).toEqual([]);
  });

  it('takes newer text after its own edits are saved', async () => {
    const tab = await openNote({ content: OLD, currentVersion: 1 });
    await tab.typeTitle('T, edited');
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 2000 });
    await settle(50);
    await tab.receive({ content: NEW, currentVersion: 5 });
    expect(tab.text()).toBe('Newer.');
  });

  it('saves unsaved typing against the version it was typed on, not the newest', async () => {
    const tab = await openNote({ content: OLD, currentVersion: 1 });
    await tab.typeTitle('T, edited');
    await tab.receive({ content: NEW, currentVersion: 2 });
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 2000 });
    expect(saves()[0]).toEqual({ content: OLD, baseVersion: 1 });
    expect(onSave.mock.calls[0][0]).toBe('T, edited');
  });

  it('does not restore a draft older than the note, but offers it', async () => {
    saveNoteDraft(noteId, { title: 'T', content: OLD, baseVersion: 1 });
    const tab = await openNote({ content: NEW, currentVersion: 2 });
    await settle(900);
    expect(tab.text()).toBe('Newer.');
    expect(saves()).toEqual([]);
    expect(getNoteDraft(noteId)?.content).toBe(OLD);

    expect(toasts).toHaveLength(1);
    await act(async () => toasts[0].action?.onAction?.());
    expect(tab.text()).toBe('Old text.');
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 2000 });
    expect(saves()[0]).toEqual({ content: OLD, baseVersion: 2 });
  });

  it('lets go of a restored draft when the server turns out to be newer', async () => {
    saveNoteDraft(noteId, { title: 'T', content: '<p>Old text. Mine.</p>', baseVersion: 1 });
    const tab = await openNote({ content: OLD, contentVersion: 1 });
    expect(tab.text()).toBe('Old text. Mine.');
    await tab.receive({ content: NEW, currentVersion: 2 });
    await settle(900);
    expect(tab.text()).toBe('Newer.');
    expect(saves()).toEqual([]);
    expect(toasts).toHaveLength(1);
  });

  it('still recovers a draft typed on the current version', async () => {
    saveNoteDraft(noteId, { title: 'T', content: '<p>Old text. Mine.</p>', baseVersion: 1 });
    const tab = await openNote({ content: OLD, currentVersion: 1 });
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 2000 });
    expect(tab.text()).toBe('Old text. Mine.');
    expect(saves()[0]).toEqual({ content: '<p>Old text. Mine.</p>', baseVersion: 1 });
  });

  it('leaves no draft behind when hidden with everything saved', async () => {
    const tab = await openNote({ content: OLD, currentVersion: 1 });
    await tab.typeTitle('T, edited');
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 2000 });
    await settle(50);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 409 })));
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    vi.unstubAllGlobals();
    expect(getNoteDraft(noteId)).toBeNull();
  });
});
