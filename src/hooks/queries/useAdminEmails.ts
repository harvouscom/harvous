/** Admin › Emails: the list, one email, and who it would reach. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmailTagValues } from '@/data/email-tags';
import type { EmailDraft } from '@/utils/email-blocks';
import type { EmailDelivery } from '@/utils/email-delivery';
import { api } from '../../../spa/src/lib/api';
import { useHarvousAdminCheck } from './useVotdPreview';

export type AdminEmailRow = {
  id: string;
  status: 'draft' | 'preparing' | 'scheduled' | 'sent';
  subject: string;
  picture: string;
  sentAt: string | null;
  sentTo: number | null;
  sendAt: string | null;
  opens: number;
  presses: number;
  cameBack: number | null;
  updatedAt: string;
};
export type AdminEmail = AdminEmailRow & EmailDraft & { version: number; away: number | null; problem: string | null; stopped: boolean };
export type EmailAudience = {
  /** How many the chosen settings reach, out of everyone who may be emailed. */
  reached: number;
  everyone: number;
  unsubscribed: number;
  bounced: number;
  children: number;
  address: string;
  /** Why this server can't email the list yet. */
  notReady: string | null;
  tags: string[];
};
export type EmailPerson = { id: string; name: string; email: string; values: EmailTagValues };

export const EMAIL_STATE = { draft: 'Draft', preparing: 'Getting ready', scheduled: 'Scheduled', sent: 'Sent' } as const;

const KEY = ['admin', 'emails'] as const;
const path = (id: string) => `/api/admin/emails/${encodeURIComponent(id)}`;

export function useAdminEmails() {
  const admin = useHarvousAdminCheck();
  return useQuery({ queryKey: [...KEY, 'list'], queryFn: () => api.get<{ emails: AdminEmailRow[] }>('/api/admin/emails'), enabled: Boolean(admin.data?.isAdmin) });
}

/** Who the settings reach. Keeps the last numbers up while new ones load. */
export function useEmailAudience({ who, lastVisit, withTag, withoutTag }: EmailDelivery, on: boolean) {
  const admin = useHarvousAdminCheck();
  const find = { who, lastVisit, withTag, withoutTag };
  return useQuery({
    queryKey: [...KEY, 'audience', find],
    queryFn: () => api.get<EmailAudience>('/api/admin/emails/audience', find),
    enabled: Boolean(admin.data?.isAdmin && on),
    placeholderData: keepPreviousData,
  });
}

export function useEmailPeople(q: string) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: [...KEY, 'people', q],
    queryFn: () => api.get<{ people: EmailPerson[] }>('/api/admin/emails/people', { q }).then((r) => r.people),
    enabled: Boolean(admin.data?.isAdmin && q),
    placeholderData: keepPreviousData,
  });
}

/** Read fresh each time it's opened and never refetched under the writer: the editor holds the words from then on. Once approved it's watched until it has gone. */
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
    refetchInterval: ({ state }) => (state.data?.status === 'preparing' ? 2000 : state.data?.status === 'scheduled' ? 30_000 : false),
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

/** Send it to the list, or stop it. The answer is the email as it now stands. */
export function useEmailSending(id: string) {
  const queryClient = useQueryClient();
  const done = {
    onSuccess: (email: AdminEmail) => {
      queryClient.setQueryData([...KEY, 'one', id], email);
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] });
    },
    // Who it goes to, or how far it got, may be what changed.
    onError: () => void queryClient.invalidateQueries({ queryKey: [...KEY, 'audience'] }),
  };
  const post = (what: string, body?: unknown) => api.post<{ email: AdminEmail }>(`${path(id)}/${what}`, body).then((r) => r.email);
  return {
    send: useMutation({ mutationFn: (approved: { version: number; people: number }) => post('send', approved), ...done }),
    stop: useMutation({ mutationFn: () => post('stop'), ...done }),
  };
}

export const saveEmail = (id: string, draft: EmailDraft & { version: number }) => api.put<{ version: number }>(path(id), draft);
export const useTestEmail = (id: string) => useMutation({ mutationFn: () => api.post<{ to: string }>(`${path(id)}/test`) });
