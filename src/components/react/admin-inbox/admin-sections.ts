import type { IconName } from '../Icon';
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
  prototypeAdminDiscoverRouteTo,
} from '@/lib/prototype-path';

export type AdminSection = {
  key: string;
  label: string;
  icon: IconName;
  to: string;
  /** In the icon rail. Support and Discover are reached through the inbox and Go to. */
  rail: boolean;
  /** Other words Go to matches on. */
  words?: string;
};

/** Every admin page, in rail order: the inbox, the things you run, then the numbers. */
export const ADMIN_SECTIONS: AdminSection[] = [
  { key: 'inbox', label: 'Inbox', icon: 'list-check', to: prototypeAdminRouteTo(), rail: true, words: 'home needs you' },
  { key: 'churches', label: 'Churches', icon: 'church', to: prototypeAdminChurchesRouteTo(), rail: true, words: 'pilots requests leads invoices' },
  { key: 'people', label: 'People', icon: 'id-card', to: prototypeAdminPeopleRouteTo(), rail: true, words: 'email list subscribers audienceful' },
  { key: 'families', label: 'Families', icon: 'user-group', to: prototypeAdminFamiliesRouteTo(), rail: true },
  { key: 'publish', label: 'Publish', icon: 'share', to: prototypeAdminPublishRouteTo(), rail: true, words: 'starter content' },
  { key: 'votd', label: "Today's Passage", icon: 'scroll', to: prototypeAdminVotdRouteTo(), rail: true, words: 'votd verse of the day' },
  { key: 'support', label: 'Support', icon: 'envelope', to: prototypeAdminSupportRouteTo(), rail: false, words: 'tickets feedback' },
  { key: 'discover', label: 'Discover', icon: 'compass', to: prototypeAdminDiscoverRouteTo(), rail: false, words: 'submissions listings' },
  { key: 'usage', label: 'Usage', icon: 'chart-pie', to: prototypeAdminUsageRouteTo(), rail: true, words: 'users signups paid' },
  { key: 'pulse', label: 'Pulse', icon: 'heart-pulse', to: prototypeAdminPulseRouteTo(), rail: true },
  { key: 'reports', label: 'Reports', icon: 'calendar', to: prototypeAdminReportsRouteTo(), rail: true },
  { key: 'maintenance', label: 'Maintenance', icon: 'wrench', to: prototypeAdminMaintenanceRouteTo(), rail: true },
];

/** Opens Go to from anywhere in the admin: the rail's button, the inbox's bar, and ⌘K. */
export const ADMIN_GO_TO_EVENT = 'harvousAdminOpenGoTo';

export function openAdminGoTo(): void {
  window.dispatchEvent(new CustomEvent(ADMIN_GO_TO_EVENT));
}
