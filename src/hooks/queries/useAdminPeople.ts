/** Admin › People: the email list, one person, their tags, and the copy from Audienceful. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useHarvousAdminCheck } from './useVotdPreview';

const API_BASE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL ? String(import.meta.env.VITE_API_BASE_URL) : '';

export const PEOPLE_EXPORT_URL = `${API_BASE}/api/admin/people/export.csv`;

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}/api/admin/people${path}`, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

export type PeopleFilter = 'all' | 'members' | 'email-only' | 'unsubscribed' | 'bounced';
export type ContactStatus = 'subscribed' | 'unconfirmed' | 'unsubscribed' | 'bounced';

export type AdminPersonRow = {
  id: string;
  email: string;
  userId: string | null;
  firstName: string | null;
  lastName: string | null;
  status: ContactStatus;
  tags: string[];
  plus: boolean;
  child: boolean;
  lastActiveAt: string | null;
};

export type AdminPerson = AdminPersonRow & {
  statusChangedAt: string;
  emailVerified: boolean | null;
  signupAttribution: Record<string, string> | null;
  audienceful: Record<string, unknown> | null;
  createdAt: string;
  joinedAt: string | null;
  churchName: string | null;
};

export type AudiencefulReport = {
  dryRun: boolean;
  audienceful: { people: number; byStatus: Record<string, number>; tags: Record<string, number>; fields: string[] };
  added: number;
  updated: number;
  membersAdded: number;
  list: Record<string, number>;
};

type PeopleList = {
  people: AdminPersonRow[];
  matching: number;
  counts: { all: number; members: number; subscribed: number; unsubscribed: number; bounced: number };
  tags: Array<{ tag: string; people: number }>;
};

export function useAdminPeople(find: { q: string; filter: PeopleFilter; tag: string; limit: number }) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'people', 'list', find],
    queryFn: () => adminFetch<PeopleList>(`?${new URLSearchParams({ ...find, limit: String(find.limit) })}`),
    enabled: Boolean(admin.data?.isAdmin),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export function useAdminPerson(id: string | null) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'people', 'one', id],
    queryFn: () => adminFetch<{ person: AdminPerson }>(`/${encodeURIComponent(id!)}`).then((r) => r.person),
    enabled: Boolean(admin.data?.isAdmin && id),
    staleTime: 5_000,
  });
}

function usePeopleMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin', 'people'] }) });
}

export const usePersonTag = (id: string) =>
  usePeopleMutation(({ tag, on }: { tag: string; on: boolean }) =>
    adminFetch<{ tags: string[] }>(`/${encodeURIComponent(id)}/tags`, { method: on ? 'POST' : 'DELETE', body: JSON.stringify({ tag }) }),
  );

/** `apply: false` counts and changes nothing. */
export const useAudiencefulImport = () =>
  usePeopleMutation(({ apply }: { apply: boolean }) => adminFetch<AudiencefulReport>('/import', { method: 'POST', body: JSON.stringify({ apply }) }));
