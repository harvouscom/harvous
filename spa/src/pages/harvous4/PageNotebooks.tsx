/** The other notebooks a page is in, and the way to put it in one more. It is one page in all of them. */
import { useRef, useState } from 'react';
import Icon from '@/components/react/Icon';
import { normalizeFolderKey } from '@/utils/note-folder-display';
import { useDismissOnOutside } from '../../hooks/usePopoverDismiss';
import type { NoteDetail } from '../../hooks/queries/useNote';
import { NotebookCover } from './Notebook';
import { buildNotebooks } from './shelf';
import { useFiling } from './use-filing';
import { useNotebooksOfPage, useOpenNotebook } from './use-notebooks-of-page';

export default function PageNotebooks({ note, spaceId }: { note: NoteDetail; spaceId: string | null }) {
  const { others, folders } = useNotebooksOfPage(note.id, spaceId);
  const open = useOpenNotebook();
  const file = useFiling();
  const [choosing, setChoosing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismissOnOutside(ref, () => setChoosing(false), choosing);

  const yours = buildNotebooks({
    navigation: undefined, threads: [], plans: [], gatherings: [], folders, noteCount: 0, now: new Date(),
  }).filter((n) => n.target.kind === 'folder');
  const holds = (title: string) =>
    !!folders.find((folder) => folder.name === title)?.pages.some((page) => page.id === note.id);
  const typed = name.trim();
  const existing = yours.find((n) => normalizeFolderKey(n.title) === normalizeFolderKey(typed));

  const change = async (title: string, inside: boolean) => {
    if (busy) return;
    setBusy(true);
    if (await file(note, title, inside)) setName('');
    setBusy(false);
  };

  return (
    <div className="h4-also" ref={ref}>
      {others.length ? <span className="h4-also__label">Also in</span> : null}
      {others.map((notebook) => (
        <button key={notebook.id} type="button" className="h4-also__one" onClick={() => open(notebook)}>
          <NotebookCover notebook={notebook} small />
          {notebook.title}
        </button>
      ))}
      <button
        type="button"
        className="h4-topics__add"
        aria-expanded={choosing}
        aria-haspopup="dialog"
        onClick={() => setChoosing(!choosing)}
      >
        <Icon name="plus" size={10} aria-hidden />
        Notebook
      </button>
      {choosing ? (
        <div className="h4-choose" role="dialog" aria-label="Your notebooks">
          <ul>
            {yours.map((notebook) => (
              <li key={notebook.id}>
                <button
                  type="button"
                  aria-pressed={holds(notebook.title)}
                  disabled={busy}
                  onClick={() => void change(notebook.title, !holds(notebook.title))}
                >
                  <NotebookCover notebook={notebook} small />
                  <span>{notebook.title}</span>
                  {holds(notebook.title) ? <Icon name="check" size={13} aria-hidden /> : null}
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (typed && !(existing && holds(existing.title))) void change(existing?.title ?? typed, true);
            }}
          >
            <input
              value={name}
              maxLength={60}
              placeholder="New notebook"
              aria-label="New notebook"
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="h4-go" disabled={!typed || busy}>Add</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
