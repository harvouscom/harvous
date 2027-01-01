/** The cover a page lies on: the top edge of its notebook, which opens it. */
import { useLayoutEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { prototypeHomeRouteTo } from '@/lib/prototype-path';
import { useNavigation } from '../../hooks/queries/useNavigation';
import { usePrototypeStudyThreads } from '../../hooks/queries/usePrototypeStudyThreads';
import { usePrototypeHomeSpaceId } from '../../hooks/usePrototypeHomeSpaceId';
import { useSwitchToSpace } from '../../hooks/useSwitchToSpace';
import { parentForSpace } from '../../layouts/proto-location';
import { normalizePrototypeApiSpaceId } from '../../utils/prototype-space-api-id';
import { NotebookGlyph, paint } from './Notebook';
import { NOTEBOOK_PARAM } from './open-notebook';
import { notebookOfPage } from './shelf';
import './harvous-4.css';

const ROUTE_CLASS = 'harvous-4-writing';

export default function PageCover({ noteId, spaceId }: { noteId: string | null; spaceId: string | null }) {
  useLayoutEffect(() => {
    document.documentElement.classList.add(ROUTE_CLASS);
    return () => document.documentElement.classList.remove(ROUTE_CLASS);
  }, []);
  const navigate = useNavigate();
  const switchToSpace = useSwitchToSpace();
  const { homeSpaceId } = usePrototypeHomeSpaceId();
  const navigation = useNavigation().data;
  const threads = usePrototypeStudyThreads(homeSpaceId ?? undefined).data;
  const notebook = notebookOfPage({ noteId, spaceId, navigation, threads: threads ?? [], now: new Date() });

  const open = () => {
    const { target } = notebook;
    void navigate({
      to: prototypeHomeRouteTo(),
      search: target.kind === 'space' ? {} : { [NOTEBOOK_PARAM]: target.kind === 'thread' ? target.threadId : 'year' },
    } as any);
    if (target.kind === 'space') {
      switchToSpace(normalizePrototypeApiSpaceId(target.space.id) ?? target.space.id, parentForSpace(target.space));
    } else {
      switchToSpace(null);
    }
  };

  return (
    <button type="button" className="h4-page-cover" style={paint(notebook.cover)} onClick={open}>
      <NotebookGlyph glyph={notebook.glyph} />
      <span>{notebook.title}</span>
    </button>
  );
}
