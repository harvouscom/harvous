/** Behind the three dots of a notebook of your own: its name, its pages, and taking it off the shelf. */
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import Icon from '@/components/react/Icon';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { toast } from '@/utils/toast';
import { useRemoveFolder } from '../../hooks/mutations/useRemoveFolder';
import { ownFoldersQueryKey } from '../../hooks/queries/useOwnFolders';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { api } from '../../lib/api';
import { toastError } from '../../lib/error-copy';
import Layer from './Layer';
import { useFinishing } from './finished';
import { NOTEBOOK_PARAM } from './open-notebook';
import { folderId } from './shelf';

export default function NotebookMenu({ id, name, pages, named, onPages, onClose }: {
  id: string; name: string; pages: number;
  /** A folder's name and place are changed here. A Thread's are changed with its other tools. */
  named: boolean;
  onPages: () => void; onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const removeFolder = useRemoveFolder();
  const { finish, renamed } = useFinishing();
  const [text, setText] = useState(name);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = text.trim();
  const changed = next !== '' && next !== name;

  const rename = async () => {
    if (!changed || busy) return;
    setBusy(true);
    try {
      await api.post('/api/notebooks/rename', { from: name, to: next });
      await renamed(id, folderId(next));
      await queryClient.invalidateQueries({ queryKey: ['prototype', 'space'] });
      void queryClient.invalidateQueries({ queryKey: ['space'] });
      void queryClient.invalidateQueries({ queryKey: ['note'] });
      onClose();
      void navigate({ to: prototypeHomeRouteTo(), search: { [NOTEBOOK_PARAM]: folderId(next) }, replace: true } as any);
    } catch (error) {
      toastError(error, 'Could not change the name');
      setBusy(false);
    }
  };
  const takeOff = async () => {
    if (!homeSpaceId || busy) return;
    setBusy(true);
    try {
      await removeFolder.mutateAsync({ spaceId: homeSpaceId, folderName: name });
      await queryClient.invalidateQueries({ queryKey: ownFoldersQueryKey(homeSpaceId) });
      toast.success(`${name} is off your shelf`);
      onClose();
      void navigate({ to: prototypeHomeRouteTo() });
    } catch (error) {
      toastError(error, 'Could not take it off your shelf');
      setBusy(false);
    }
  };

  if (asking) {
    return (
      <Layer label="Take it off your shelf?" onClose={onClose} width={440} foot={
        <>
          <button type="button" className="h4-go" disabled={busy} onClick={() => void takeOff()}>Take off</button>
          <button type="button" className="h4-pill" onClick={() => setAsking(false)}>Keep it</button>
        </>
      }>
        <h2>Take it off your shelf?</h2>
        <p className="h4-none">
          {pages ? `Its ${pages === 1 ? 'page stays' : `${pages} pages stay`} in All notes. Nothing you wrote is deleted.` : 'There is nothing written in it yet.'}
        </p>
      </Layer>
    );
  }
  return (
    <Layer label="Notebook" onClose={onClose} width={440} foot={changed ? (
      <button type="button" className="h4-go" disabled={busy} onClick={() => void rename()}>Save name</button>
    ) : undefined}>
      <h2>{named ? 'Notebook' : name}</h2>
      {named ? <form className="h4-find" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
        <Icon name="pen-to-square" size={15} aria-hidden />
        <input value={text} maxLength={60} aria-label="Name" onChange={(event) => setText(event.target.value)} />
      </form> : null}
      <ul className="h4-rows">
        {pages ? (
          <li>
            <button type="button" onClick={() => { onClose(); onPages(); }}>
              <span className="h4-rows__tile"><Icon name="note-sticky" size={15} aria-hidden /></span>
              <span className="h4-rows__text"><strong>{named ? 'All its pages' : 'Pages and tools'}</strong><span>{pages === 1 ? '1 page' : `${pages} pages`}</span></span>
              <Icon name="caret-right" size={12} aria-hidden />
            </button>
          </li>
        ) : null}
        <li>
          <button type="button" onClick={() => { void finish(id, name); onClose(); void navigate({ to: prototypeHomeRouteTo() }); }}>
            <span className="h4-rows__tile"><Icon name="circle-check" size={15} aria-hidden /></span>
            <span className="h4-rows__text"><strong>Finish</strong><span>Moves to Finished, with every page</span></span>
            <Icon name="caret-right" size={12} aria-hidden />
          </button>
        </li>
        {named ? <li>
          <button type="button" onClick={() => setAsking(true)}>
            <span className="h4-rows__tile"><Icon name="xmark" size={15} aria-hidden /></span>
            <span className="h4-rows__text"><strong>Take off shelf</strong><span>What you wrote stays</span></span>
            <Icon name="caret-right" size={12} aria-hidden />
          </button>
        </li> : null}
      </ul>
    </Layer>
  );
}
