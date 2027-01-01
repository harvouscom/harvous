/**
 * The seven places of Harvous HQ, and which admin page belongs to which (Derek, 2027-01-01,
 * canvas "What if the admin were its own app?": A, places on the left). Twelve pages became
 * places with tabs; every page keeps the address it had, so old links still open.
 */
import {
  prototypeAdminRouteTo,
  prototypeAdminUsageRouteTo,
  prototypeAdminReportsRouteTo,
  prototypeAdminVotdRouteTo,
  prototypeAdminPulseRouteTo,
  prototypeAdminPublishRouteTo,
  prototypeAdminMaintenanceRouteTo,
  prototypeAdminSupportRouteTo,
  prototypeAdminChurchesRouteTo,
  prototypeAdminFamiliesRouteTo,
  prototypeAdminPeopleRouteTo,
  prototypeAdminEmailsRouteTo,
  prototypeAdminDiscoverRouteTo,
} from '@/lib/prototype-path';
import type { HqIconName } from './HqIcon';

export type HqPage = {
  key: string;
  /** On its tab, and in Go to. */
  label: string;
  to: string;
  /** Other words Go to matches on. */
  words?: string;
};

export type HqPlace = {
  key: string;
  label: string;
  icon: HqIconName;
  /** In the phone's bottom bar; the rest are under More. */
  phone: boolean;
  /** The first page is where the place opens. Two or more show as tabs. */
  pages: HqPage[];
};

export const HQ_PLACES: HqPlace[] = [
  {
    key: 'inbox',
    label: 'Inbox',
    icon: 'inbox',
    phone: true,
    pages: [
      { key: 'inbox', label: 'Waiting', to: prototypeAdminRouteTo(), words: 'inbox home needs you' },
      { key: 'support', label: 'All tickets', to: prototypeAdminSupportRouteTo(), words: 'support feedback closed' },
    ],
  },
  {
    key: 'churches',
    label: 'Churches',
    icon: 'church',
    phone: true,
    pages: [
      { key: 'churches', label: 'Churches', to: prototypeAdminChurchesRouteTo(), words: 'pilots requests leads invoices' },
    ],
  },
  {
    key: 'people',
    label: 'People',
    icon: 'people',
    phone: true,
    pages: [
      { key: 'people', label: 'Everyone', to: prototypeAdminPeopleRouteTo(), words: 'people members subscribers audienceful' },
      { key: 'families', label: 'Families', to: prototypeAdminFamiliesRouteTo(), words: 'household' },
    ],
  },
  {
    key: 'emails',
    label: 'Emails',
    icon: 'mail',
    phone: false,
    pages: [
      { key: 'emails', label: 'Emails', to: prototypeAdminEmailsRouteTo(), words: 'write newsletter drafts sent send' },
    ],
  },
  {
    key: 'content',
    label: 'Content',
    icon: 'content',
    phone: true,
    pages: [
      { key: 'votd', label: 'Today’s passage', to: prototypeAdminVotdRouteTo(), words: "today's votd verse of the day" },
      { key: 'discover', label: 'Discover', to: prototypeAdminDiscoverRouteTo(), words: 'submissions listings' },
      { key: 'publish', label: 'Starter spaces', to: prototypeAdminPublishRouteTo(), words: 'publish starter content' },
    ],
  },
  {
    key: 'numbers',
    label: 'Numbers',
    icon: 'chart',
    phone: false,
    pages: [
      { key: 'usage', label: 'Overview', to: prototypeAdminUsageRouteTo(), words: 'usage numbers users signups paid' },
      { key: 'pulse', label: 'What people study', to: prototypeAdminPulseRouteTo(), words: 'pulse' },
      { key: 'reports', label: 'Reports', to: prototypeAdminReportsRouteTo(), words: 'months seasons' },
    ],
  },
  {
    key: 'system',
    label: 'System',
    icon: 'gear',
    phone: false,
    pages: [
      { key: 'maintenance', label: 'Problems and repairs', to: prototypeAdminMaintenanceRouteTo(), words: 'maintenance system errors jobs' },
    ],
  },
];

const isAt = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

/** The place and page an address belongs to. The inbox is the admin's root, so it is the fallback. */
export function hqPlaceFor(pathname: string, places: HqPlace[] = HQ_PLACES): { place: HqPlace; page: HqPage } {
  const path = pathname.replace(/\/+$/, '');
  const home = places[0];
  for (const place of places) {
    for (const page of place.pages) {
      if (page !== home.pages[0] && isAt(path, page.to)) return { place, page };
    }
  }
  return { place: home, page: home.pages[0] };
}

/** What a page is called on its own, outside its place: "People › Families", "Churches". */
export function hqPageName(place: HqPlace, page: HqPage): string {
  return page === place.pages[0] ? place.label : page.label;
}

/** Opens Go to from anywhere in the admin: the sidebar, the phone's bar, and ⌘K. */
export const ADMIN_GO_TO_EVENT = 'harvousAdminOpenGoTo';

export function openAdminGoTo(): void {
  window.dispatchEvent(new CustomEvent(ADMIN_GO_TO_EVENT));
}
