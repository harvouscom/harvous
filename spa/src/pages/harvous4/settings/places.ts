/** Settings in Harvous 4: fifteen pages in six places, and help. The pages keep their addresses. */
import type { IconName } from '@/components/react/Icon';

export type PlaceId = 'you' | 'bible' | 'study' | 'people' | 'look' | 'notes' | 'help';

export interface Place {
  id: PlaceId;
  title: string;
  icon: IconName;
  /** What is in it, for the list on a phone. */
  holds: string;
  /** The page it opens on. Without one, it opens as a list of its own pages. */
  opens?: string;
  /** Every settings page in it, as the last part of the address. */
  pages: string[];
}

export const PLACE_PARAM = 'place';

export const PLACES: Place[] = [
  { id: 'you', title: 'You', icon: 'circle-user', holds: 'Signing in, devices and Harvous Plus', opens: 'account', pages: ['account', 'addons'] },
  { id: 'bible', title: 'Bible', icon: 'book', holds: 'Translation, books and what’s kept offline', opens: 'bible', pages: ['bible'] },
  { id: 'study', title: 'Study', icon: 'bell', holds: 'Reminders and Review', opens: 'reminders', pages: ['reminders', 'review-exercises'] },
  { id: 'people', title: 'People', icon: 'user-group', holds: 'Church, family and what you share', pages: ['church', 'family', 'child-accounts', 'sharing'] },
  { id: 'look', title: 'Look', icon: 'paintbrush', holds: 'Light or dark, background and sounds', opens: 'appearance', pages: ['appearance', 'sounds'] },
  { id: 'notes', title: 'Notes', icon: 'lock', holds: 'Lock PIN, backups and AI apps', pages: ['lock-pin', 'data', 'connector'] },
  { id: 'help', title: 'Help', icon: 'circle-info', holds: 'Reach Derek, keyboard shortcuts', pages: ['support', 'keyboard-shortcuts'] },
];

const pageIn = (pathname: string) => pathname.replace(/\/+$/, '').match(/\/settings\/([^/]+)/)?.[1];

/** The place an address is in, and whether it is the place's first page or one further in. */
export function placeAt(pathname: string, param: unknown): { place: Place; inside: boolean } | null {
  const page = pageIn(pathname);
  const place = page ? PLACES.find((p) => p.pages.includes(page)) : PLACES.find((p) => p.id === param && !p.opens);
  return place ? { place, inside: Boolean(page) && page !== place.opens } : null;
}
