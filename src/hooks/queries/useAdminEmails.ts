/** Admin › Emails: the list, one email, and who it would reach. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmailDraft } from '@/utils/email-blocks';
import { api } from '../../../spa/src/lib/api';
import { useHarvousAdminCheck } from './useVotdPreview';

export type AdminEmailRow = {
  id: string;
  status: 'draft' | 'sent';
  subject: string;
  picture: string;
  sentAt: string | null;
  sentTo: number | null;
  updatedAt: string;
};
export type AdminEmail = AdminEmailRow & EmailDraft & { version: number };
export type EmailAudience = {
  everyone: number;
  members: number;
  emailOnly: number;
  unsubscribed: number;
  bounced: number;
  children: number;
  address: string;
};

const KEY = ['admin', 'emails'] as const;
const path = (id: string) => `/api/admin/emails/${encodeURIComponent(id)}`;

function useAdminGet<T>(key: string, url: string, on = true) {
  const admin = useHarvousAdminCheck();
  return useQuery({ queryKey: [...KEY, key], queryFn: () => api.get<T>(url), enabled: Boolean(admin.data?.isAdmin && on) });
}

export const useAdminEmails = () => useAdminGet<{ emails: AdminEmailRow[] }>('list', '/api/admin/emails');
export const useEmailAudience = (on: boolean) => useAdminGet<EmailAudience>('audience', '/api/admin/emails/audience', on);

/** Read fresh each time it's opened and never refetched under the writer: the editor holds the words from then on. */
export function useAdminEmail(id: string) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: [...KEY, 'one', id],
    queryFn: () => api.get<{ email: AdminEmail }>(path(id)).then((r) => r.email),
    enabled: Boolean(admin.data?.isAdmin),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** From a starter's id, or another email's. */
export function useNewEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (from: string) => api.post<{ email: AdminEmail }>('/api/admin/emails', { from }).then((r) => r.email),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] }),
  });
}

export function useDeleteEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<{ ok: true }>(path(id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] }),
  });
}

export const saveEmail = (id: string, draft: EmailDraft & { version: number }) => api.put<{ version: number }>(path(id), draft);
export const useTestEmail = (id: string) => useMutation({ mutationFn: () => api.post<{ to: string }>(`${path(id)}/test`) });
