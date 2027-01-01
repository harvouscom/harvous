/** What Admin › People says about somebody, in words. */
import type { AdminPersonRow, ContactStatus } from '@/hooks/queries/useAdminPeople';

export const STATUS_LABEL: Record<ContactStatus, string> = {
  subscribed: 'Gets emails',
  unconfirmed: 'Not confirmed',
  unsubscribed: 'Unsubscribed',
  bounced: 'Bounced',
};

export const personName = (p: Pick<AdminPersonRow, 'firstName' | 'lastName' | 'email'>): string =>
  [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email;

export const personKind = (p: Pick<AdminPersonRow, 'userId' | 'plus' | 'child'>): string =>
  !p.userId ? 'Email only' : p.child ? 'Child member' : p.plus ? 'Plus member' : 'Member';

const day = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function formatDay(value: string | null | undefined): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? day(date) : '—';
}

export function formatLastHere(value: string | null, now = new Date()): string {
  if (!value) return '—';
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(new Date(value))) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 14 ? `${days} days ago` : formatDay(value);
}

const label = (key: string) => {
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function words(value: unknown): string {
  if (value === true || value === 'true') return 'Yes';
  if (value === false || value === 'false') return 'No';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) {
    // A bare date is that day everywhere, not midnight in London.
    return formatDay(value.length === 10 ? `${value}T00:00:00` : value);
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Shown elsewhere in the panel, or meaningless outside Audienceful. */
const SHOWN_ELSEWHERE = new Set(['id', 'uid', 'email', 'tags', 'extra_data', 'first_name', 'last_name']);

/** Everything Audienceful held on them that has a value, its custom fields included. */
export function audiencefulDetails(from: Record<string, unknown> | null): Array<[string, string]> {
  if (!from) return [];
  const extra = from.extra_data && typeof from.extra_data === 'object' ? (from.extra_data as Record<string, unknown>) : {};
  return [...Object.entries(from), ...Object.entries(extra)]
    .filter(([key, value]) => !SHOWN_ELSEWHERE.has(key) && value != null && value !== '' && !(Array.isArray(value) && !value.length))
    .map(([key, value]) => [label(key), words(value)]);
}

/** Tags Audienceful holds. Taking one off here would only last until the next copy. */
export function audiencefulTags(from: Record<string, unknown> | null): Set<string> {
  const tags = Array.isArray(from?.tags) ? (from.tags as Array<string | { name?: string }>) : [];
  return new Set(tags.map((tag) => (typeof tag === 'string' ? tag : (tag?.name ?? '')).trim().toLowerCase()));
}
