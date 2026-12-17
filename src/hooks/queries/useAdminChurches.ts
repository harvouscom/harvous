import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useHarvousAdminCheck } from './useVotdPreview';

const API_BASE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL)
    : '';

async function adminApiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function adminApiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export type AdminChurch = {
  id: string;
  orgId: string;
  hmcChurchId?: string | null;
  name: string;
  city: string | null;
  state: string | null;
  country: string | null;
  createdBy: string;
  billingPlan: string | null;
  billingStatus?: string | null;
  /** Concierge-pilot window; sponsored while this is in the future. */
  pilotUntil?: string | null;
  isActive: boolean;
  createdAt: string;
  spaceCount: number;
  /** Counts only — "is this church using Harvous?" (server/utils/church-admin-health.ts). */
  health?: AdminChurchHealth | null;
  /** Why to look at it today, most urgent first. Empty = healthy. */
  attention?: AdminChurchAttention[];
  /** Newest concierge note (ChurchAdminNotes). */
  lastNoteAt?: string | null;
  /** `attention` less what a note in the last two weeks already covers: the "Needs you" reasons. */
  needsYou?: AdminChurchAttention[];
};

export type AdminChurchHealth = {
  connectedCount: number;
  staffCount: number;
  channelCount: number;
  serviceTimeCount: number;
  joinedByLinkCount: number;
  inReviewCount: number;
  lastPostAt: string | null;
};

export type AdminChurchAttention =
  | 'lapsed'
  | 'pilot_ending'
  | 'never_posted'
  | 'no_service_times'
  | 'no_one_connected'
  | 'quiet';

export type AdminHmcChurchResult = {
  id: string;
  shortId: string;
  name: string;
  city: string;
  state: string;
  address?: string | null;
};

/** Aggregated Settings → My Church HMC picks (outreach demand; no user PII). */
export type AdminHmcInterestRow = {
  hmcChurchId: string;
  churchName: string | null;
  churchCity: string | null;
  churchState: string | null;
  userCount: number;
  registeredChurchId: string | null;
  registeredOrgId: string | null;
};

export type StaffSyncResult = {
  success: boolean;
  staffCount: number;
  spaces: { spaceId: string; title: string; added: number; promoted: number; removed: number; healedOwner: boolean }[];
  warnings: string[];
};

export type ClerkOrgOption = {
  id: string;
  name: string;
  slug: string | null;
  memberCount?: number;
  registered: boolean;
};

/** Clerk orgs available to register — powers the admin picker (no id pasting). */
export function useClerkOrgs() {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'churches', 'clerk-orgs'],
    queryFn: () => adminApiGet<{ success: boolean; orgs: ClerkOrgOption[] }>('/api/admin/churches/clerk-orgs'),
    enabled: admin.data?.isAdmin === true,
    staleTime: 30_000,
    retry: false,
  });
}

export function useAdminChurches() {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'churches'],
    queryFn: () =>
      adminApiGet<{ success: boolean; churches: AdminChurch[]; billingReady?: boolean }>('/api/admin/churches'),
    enabled: admin.data?.isAdmin === true,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

export function useAdminHmcInterest() {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'churches', 'hmc-interest'],
    queryFn: () =>
      adminApiGet<{ success: boolean; interest: AdminHmcInterestRow[] }>('/api/admin/churches/hmc-interest'),
    enabled: admin.data?.isAdmin === true,
    staleTime: 30_000,
    refetchOnMount: 'always',
  });
}

/** Stable helper for typeahead (avoids remounting search when mutation object identity changes). */
export async function searchAdminHmcChurches(
  q: string,
  state: string,
  limit = 20,
): Promise<AdminHmcChurchResult[]> {
  const params = new URLSearchParams({
    q,
    state,
    limit: String(limit),
  });
  const data = await adminApiGet<{ success: boolean; results: AdminHmcChurchResult[] }>(
    `/api/admin/churches/hmc/search?${params.toString()}`,
  );
  return data.results;
}

export function useRegisterChurch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      orgId: string;
      name?: string;
      city?: string;
      state?: string;
      country?: string;
      hmcChurchId?: string;
    }) =>
      adminApiPost<{ success: boolean; church: AdminChurch; clerkOrg: { name: string; slug: string | null } }>(
        '/api/admin/churches',
        body,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

export function useCreateChurchSpace(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { title: string; ownerUserId: string; description?: string; color?: string }) =>
      adminApiPost<{ success: boolean; space: { id: string; title: string } }>(
        `/api/admin/churches/${churchId}/spaces`,
        body,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

export function useSyncChurchStaff(churchId: string) {
  return useMutation({
    mutationFn: () => adminApiPost<StaffSyncResult>(`/api/admin/churches/${churchId}/sync-staff`),
  });
}

export function useSetChurchActive(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (active: boolean) =>
      adminApiPost<{ success: boolean; church: AdminChurch }>(
        `/api/admin/churches/${churchId}/${active ? 'reactivate' : 'deactivate'}`,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

/**
 * Set or clear the concierge-pilot window. `days` extends from now; `null` ends
 * the pilot immediately (church-scoped writes then refuse until it pays).
 */
export function useSetChurchPilot(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (days: number | null) =>
      adminApiPost<{ success: boolean; church: AdminChurch }>(
        `/api/admin/churches/${churchId}/pilot`,
        { days },
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

/**
 * Mark a church paid by hand (invoice) or clear that. Refused server-side for a church
 * Polar is billing — see POST /api/admin/churches/:churchId/billing.
 */
export function useSetChurchManualBilling(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paid: boolean) =>
      adminApiPost<{ success: boolean; church: AdminChurch }>(
        `/api/admin/churches/${churchId}/billing`,
        { paid },
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

/** Edit registered church name / location / HMC link (hub subtitle reads city + state). */
export function useUpdateAdminChurch(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      name?: string;
      city?: string | null;
      state?: string | null;
      country?: string | null;
      hmcChurchId?: string | null;
    }) =>
      adminApiPost<{ success: boolean; church: AdminChurch }>(
        `/api/admin/churches/${churchId}/update`,
        body,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] });
      // Hub header location comes from nav church attach — refresh after edit.
      void queryClient.invalidateQueries({ queryKey: ['navigation'] });
    },
  });
}

export function useRefreshAdminChurchHmc(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      adminApiPost<{ success: boolean; church: AdminChurch }>(
        `/api/admin/churches/${churchId}/refresh-hmc`,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] });
      void queryClient.invalidateQueries({ queryKey: ['navigation'] });
    },
  });
}

/** A church asking to join Harvous (Settings › My Church › Bring … to Harvous). */
export type AdminChurchApplication = {
  id: string;
  hmcChurchId: string | null;
  name: string;
  city: string | null;
  state: string | null;
  country: string | null;
  /** Null for a harvous.com request whose sender hasn't signed in to Harvous yet. */
  applicantUserId: string | null;
  source?: 'app' | 'site';
  applicantName?: string | null;
  applicantRole: string | null;
  contactEmail: string | null;
  timezone: string | null;
  notes: string | null;
  /** Tap answers from the app's request form (Dec 2026); absent on older and site requests. */
  startWith?: string | null;
  startWhen?: string | null;
  sundaySize?: string | null;
  status: 'pending' | 'approved' | 'declined' | 'withdrawn';
  createdAt: string;
  /** People who already picked this church in Settings — connected the moment it's approved. */
  interestCount: number;
};

export function useAdminChurchApplications(
  status: 'pending' | 'approved' | 'declined' | 'withdrawn' = 'pending',
  options: { enabled?: boolean } = {},
) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: status === 'pending' ? ['admin', 'churches', 'applications'] : ['admin', 'churches', 'applications', status],
    queryFn: () =>
      adminApiGet<{ applications: AdminChurchApplication[] }>(`/api/admin/church-applications?status=${status}`),
    enabled: admin.data?.isAdmin === true && options.enabled !== false,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

export function useDecideChurchApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; decision: 'approve' | 'decline'; note?: string | null }) =>
      adminApiPost<{ success: boolean; seededServiceTimes?: number; alreadyPickedCount?: number }>(
        `/api/admin/church-applications/${encodeURIComponent(input.id)}/${input.decision}`,
        input.decision === 'decline' ? { note: input.note ?? null } : undefined,
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] });
    },
  });
}

// ─── One church's page ───────────────────────────────────────────────────────

export type AdminChurchNote = { id: string; churchId: string; body: string; createdByUserId: string; createdAt: string };

export type AdminChurchInvoice = {
  id: string;
  churchId: string;
  amountCents: number;
  reference: string | null;
  sentAt: string;
  paidAt: string | null;
  coversUntil: string | null;
  createdAt: string;
};

export type AdminChurchStaff = { userId: string; role: string; name: string | null; email: string | null };

export type AdminChurchDetail = {
  church: AdminChurch & { timezone?: string | null; billingSubscriptionId?: string | null };
  sponsorship: { sponsored: boolean; state: 'paid' | 'pilot' | 'lapsed'; pilotUntil: string | null; pilotDaysLeft: number | null };
  billingReady: boolean;
  joinUrl: string | null;
  channels: Array<{ id: string; title: string; createdAt: string }>;
  groups: number;
  staff: AdminChurchStaff[];
  staffError: string | null;
  notes: AdminChurchNote[];
  invoices: AdminChurchInvoice[];
  applications: AdminChurchApplication[];
};

export function useAdminChurchDetail(churchId: string) {
  const admin = useHarvousAdminCheck();
  return useQuery({
    queryKey: ['admin', 'churches', 'detail', churchId],
    queryFn: () => adminApiGet<AdminChurchDetail>(`/api/admin/churches/${encodeURIComponent(churchId)}`),
    enabled: admin.data?.isAdmin === true && Boolean(churchId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

export function useAddChurchNote(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      adminApiPost<{ success: boolean; note: AdminChurchNote }>(
        `/api/admin/churches/${encodeURIComponent(churchId)}/notes`,
        { body },
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

export function useAddChurchInvoice(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { amount: string; reference?: string; sentAt?: string; paidAt?: string | null; coversUntil?: string | null }) =>
      adminApiPost<{ success: boolean; invoice: AdminChurchInvoice }>(
        `/api/admin/churches/${encodeURIComponent(churchId)}/invoices`,
        body,
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}

export function useSetChurchInvoicePaid(churchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { invoiceId: string; paid: boolean }) =>
      adminApiPost<{ success: boolean; invoice: AdminChurchInvoice }>(
        `/api/admin/churches/${encodeURIComponent(churchId)}/invoices/${encodeURIComponent(input.invoiceId)}/paid`,
        { paid: input.paid },
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'churches'] }),
  });
}
