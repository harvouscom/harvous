/** What the main pane shows at `/` in Harvous 4: Home, or the notebook that is open. */
import { useSearch } from '@tanstack/react-router';
import { useProtoShell } from '../../layouts/proto-shell-context';
import Harvous4Home from './Harvous4Home';
import Kept, { KEPT, type Kind } from './Kept';
import OwnNotebook from './OwnNotebook';
import ReviewBook from './ReviewBook';
import SpaceNotebook from './SpaceNotebook';
import { LIBRARY } from './finished';
import { NOTEBOOK_PARAM } from './open-notebook';

export default function Harvous4Page({ shared }: { shared: boolean }) {
  const { location, reviewDock } = useProtoShell();
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const open = search[NOTEBOOK_PARAM];
  if (reviewDock) return <ReviewBook />;
  if (shared) return <SpaceNotebook key={location.spaceId} />;
  if (open === KEPT) return <Kept kind={search.show === 'highlights' || search.show === 'resources' ? (search.show as Kind) : 'notes'} />;
  if (open === LIBRARY) return <Harvous4Home library />;
  if (typeof open === 'string' && open) return <OwnNotebook key={open} id={open} />;
  return <Harvous4Home />;
}
