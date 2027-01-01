/** The photo a page was read from: small in its corner, and large on black when pressed (canvas page 30). */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@/utils/toast';
import { useProtoDialogFocus } from '../../hooks/useProtoDialogFocus';
import { belongsTo, CORNER, cornerPhoto, dropPhoto, savePhoto, useWaitingPhoto, type WaitingPhoto } from './scan-photo';

type PageEditor = {
  isDestroyed?: boolean;
  isEditable?: boolean;
  getHTML: () => string;
  state: { doc: { content: { size: number }; descendants: (see: (node: { type: { name: string }; attrs: Record<string, unknown>; nodeSize: number }, pos: number) => void) => void } };
  commands: { insertContentAt: (at: number, node: object) => boolean; deleteRange: (range: { from: number; to: number }) => boolean };
};

function Large({ src, onClose, onRemove }: { src: string; onClose: () => void; onRemove?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useProtoDialogFocus({ open: true, dialogRef: ref, onDismiss: onClose });
  return createPortal(
    <div ref={ref} className="h4 h4-photo" role="dialog" aria-modal="true" aria-label={CORNER} tabIndex={-1}>
      <div className="h4-photo__bar">
        <button type="button" className="h4-photo__button" onClick={onClose}>Done</button>
      </div>
      <div className="h4-photo__page"><img src={src} alt={CORNER} /></div>
      <div className="h4-photo__bar h4-photo__bar--foot">
        {onRemove ? <button type="button" className="h4-photo__button" onClick={onRemove}>Remove photo</button> : null}
      </div>
    </div>,
    document.body,
  );
}

/** The editor on this page now. A page saved for the first time gets a new one, and only the page itself knows it. */
const editorOn = (spot: HTMLElement | null) => {
  const words = spot?.closest('.proto-editor-paper')?.querySelector('.ProseMirror') as (HTMLElement & { editor?: PageEditor }) | null | undefined;
  return words?.editor && !words.editor.isDestroyed ? words.editor : null;
};

type Here = { noteId: string; spot: HTMLElement | null; save: (editor: PageEditor) => void };
let here: Here | null = null;
let sent: WaitingPhoto | null = null;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const holds = (editor: PageEditor, alt: string) => editor.getHTML().includes(`alt="${alt}"`);

/**
 * A page saved for the first time is drawn again with a new editor, which would lose a photo put in
 * too early. So it goes in once the editor has stayed the same for a moment, and is looked for after.
 */
async function place(noteId: string, photo: WaitingPhoto): Promise<boolean> {
  const src = await savePhoto(noteId, photo.file);
  let last: PageEditor | null = null;
  let still = 0;
  for (let tries = 0; tries < 40 && still < 8; tries += 1) {
    const editor = here?.noteId === noteId ? editorOn(here.spot) : null;
    still = editor && editor === last ? still + 1 : 0;
    last = editor;
    if (editor && still >= 3 && !holds(editor, photo.alt)) {
      /* After the words, so that Backspace at the top never takes it. */
      editor.commands.insertContentAt(photo.alt === CORNER ? editor.state.doc.content.size : 0, { type: 'image', attrs: { src, alt: photo.alt } });
      here!.save(editor);
    }
    await wait(300);
  }
  return last ? holds(last, photo.alt) : false;
}

export default function PagePhoto({ noteId, title, html, createdAt, onSave }: {
  /** Empty until the page is saved for the first time. */
  noteId: string | null;
  title: string;
  html: string;
  createdAt: string | null;
  onSave: (title: string, html: string) => unknown;
}) {
  const waiting = useWaitingPhoto();
  const [open, setOpen] = useState(false);
  const mine = waiting && (!noteId || belongsTo(waiting, createdAt)) ? waiting : null;
  const titleNow = useRef(title);
  titleNow.current = title;
  const spot = useRef<HTMLSpanElement>(null);
  const [kept, setKept] = useState<{ noteId: string; src: string | null } | null>(null);
  const save = (now: PageEditor) => {
    const words = now.getHTML();
    if (noteId) setKept({ noteId, src: cornerPhoto(words) });
    void onSave(titleNow.current, words);
  };

  useEffect(() => {
    if (!noteId) return undefined;
    const now: Here = { noteId, spot: spot.current, save };
    here = now;
    return () => {
      if (here === now) here = null;
    };
  });
  useEffect(() => {
    if (!mine || !noteId || sent === mine) return;
    sent = mine;
    void place(noteId, mine)
      .catch(() => false)
      .then((kept) => {
        if (!kept) toast.error('The photo was not saved. Your words were.');
        dropPhoto();
      });
  }, [mine, noteId]);

  const src = (mine?.alt === CORNER ? mine.url : null) ?? (kept && kept.noteId === noteId ? kept.src : cornerPhoto(html));
  const remove = () => {
    setOpen(false);
    const editor = editorOn(spot.current);
    if (!editor) return;
    let at: { from: number; to: number } | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'image' && node.attrs.alt === CORNER) at = { from: pos, to: pos + node.nodeSize };
    });
    if (at) editor.commands.deleteRange(at);
    save(editor);
  };
  return (
    <>
      <span ref={spot} hidden />
      {src ? (
        <button type="button" className="h4-corner h4-corner--button" aria-label="See the photo" onClick={() => setOpen(true)}>
          <img src={src} alt="" />
        </button>
      ) : null}
      {src && open ? <Large src={src} onClose={() => setOpen(false)} onRemove={!mine && editorOn(spot.current)?.isEditable ? remove : undefined} /> : null}
    </>
  );
}
