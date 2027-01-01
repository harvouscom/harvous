/** On a computer, the way back from a page to the place it is in. Also brings the Harvous 4 styles. */
import { useLayoutEffect } from 'react';
import { useRouterState } from '@tanstack/react-router';
import Icon from '@/components/react/Icon';
import { playSound } from '@/utils/sounds';
import { ROUTE_CLASS } from '../route-class';
import type { Place } from './places';
import { useGoToPlace } from './useGoToPlace';
import '../harvous-4.css';

export default function PlaceBack({ place }: { place: Place | null }) {
  const { toPlace } = useGoToPlace();
  // The box that scrolls stays while the page in it changes, so each page starts at its top.
  const href = useRouterState({ select: (s) => s.location.href });
  useLayoutEffect(() => {
    document.querySelector('.h4-settings :is(.proto-settings__detail, .proto-settings-sheet__body)')?.scrollTo(0, 0);
  }, [href]);
  useLayoutEffect(() => () => document.documentElement.classList.remove(ROUTE_CLASS), []);
  if (!place) return null;
  return (
    <button
      type="button"
      className="h4-settings__back"
      onClick={() => {
        playSound('nav.drillOut');
        toPlace(place);
      }}
    >
      <Icon name="caret-left" size={14} aria-hidden />
      <span>{place.title}</span>
    </button>
  );
}
