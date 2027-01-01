import { useNavigate } from '@tanstack/react-router';
import { prototypeHref, prototypeSettingsRouteTo } from '@/lib/prototype-path';
import { PLACE_PARAM, type Place } from './places';

/** To a place, or to one of its pages. Within Settings it replaces, so Back leaves Settings. */
export function useGoToPlace() {
  const navigate = useNavigate();
  const go = (to: string, search: Record<string, string>, replace: boolean) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void navigate({ to, search, replace } as any);
  return {
    toPage: (page: string, replace = true) => go(prototypeHref(`settings/${page}`), {}, replace),
    toPlace: (place: Place, replace = true) =>
      place.opens ? go(prototypeHref(`settings/${place.opens}`), {}, replace) : go(prototypeSettingsRouteTo(), { [PLACE_PARAM]: place.id }, replace),
  };
}
