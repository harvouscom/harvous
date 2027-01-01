/** What the main pane shows at `/` in Harvous 4: Home, or the notebook that is open. */
import { useSearch } from '@tanstack/react-router';
import { useProtoShell } from '../../layouts/proto-shell-context';
import Harvous4Home from './Harvous4Home';
import OwnNotebook from './OwnNotebook';
import SpaceNotebook from './SpaceNotebook';
import { NOTEBOOK_PARAM } from './open-notebook';

export default function Harvous4Page({ shared }: { shared: boolean }) {
  const { location } = useProtoShell();
  const open = (useSearch({ strict: false }) as Record<string, unknown>)[NOTEBOOK_PARAM];
  if (shared) return <SpaceNotebook key={location.spaceId} />;
  if (typeof open === 'string' && open) return <OwnNotebook key={open} id={open} />;
  return <Harvous4Home />;
}
