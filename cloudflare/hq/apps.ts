import type { Env } from './types';

/** The two apps' own admin APIs. HQ changes nothing except through these, the same calls their admin pages make. */

export class AppError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null = null) {
    super(message);
  }
}

async function read(res: Response, app: string): Promise<any> {
  const body = (await res.json().catch(() => null)) as any;
  if (res.ok && body !== null) return body;
  if (res.status === 401) throw new AppError(`${app} didn't accept HQ's key`, 401);
  throw new AppError(typeof body?.error === 'string' ? body.error : `${app} answered ${res.status}`, res.status, body?.code ?? null);
}

export interface Ticket {
  id: string;
  ticketNumber: number | null;
  topic: string | null;
  message: string;
  userName: string | null;
  userEmail: string | null;
  status: string;
  createdAt: string;
  repliedAt?: string | null;
}

export interface ChurchRequest {
  id: string;
  status: string;
  name: string;
  city: string | null;
  state: string | null;
  country: string | null;
  applicantUserId: string | null;
  applicantName: string | null;
  applicantRole: string | null;
  contactEmail: string | null;
  hmcChurchId: string | null;
  notes: string | null;
  startWith: string | null;
  startWhen: string | null;
  sundaySize: string | null;
  source: string | null;
  createdAt: string;
  decisionNote?: string | null;
  interestCount?: number;
}

export interface Problem {
  issueSignature: string;
  message: string;
  count: number;
  lastSeen: string;
  topRoute: string | null;
  status: string;
}

export class HarvousApi {
  constructor(private readonly env: Env) {}

  get configured(): boolean {
    return Boolean(this.env.HARVOUS_ADMIN_SECRET);
  }

  private async call(path: string, method = 'GET', body?: unknown): Promise<any> {
    const res = await fetch(`${this.env.HARVOUS_API}/api/admin/${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.env.HARVOUS_ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    return read(res, 'Harvous');
  }

  openTickets = async (): Promise<Ticket[]> => (await this.call('support/tickets?status=open&limit=100')).tickets;
  ticket = async (id: string): Promise<Ticket> => (await this.call(`support/tickets/${encodeURIComponent(id)}`)).ticket;
  patchTicket = async (id: string, patch: { status?: 'open' | 'closed'; read?: boolean; replied?: boolean }): Promise<Ticket> =>
    (await this.call(`support/tickets/${encodeURIComponent(id)}`, 'PATCH', patch)).ticket;
  addTicketNote = (id: string, note: string) => this.call(`support/tickets/${encodeURIComponent(id)}/notes`, 'POST', { note });

  requests = async (status: string): Promise<ChurchRequest[]> => (await this.call(`church-applications?status=${status}`)).applications;
  approve = (id: string) => this.call(`church-applications/${encodeURIComponent(id)}/approve`, 'POST', {});
  decline = (id: string, note: string) => this.call(`church-applications/${encodeURIComponent(id)}/decline`, 'POST', { note });

  problems = async (): Promise<Problem[]> =>
    (await this.call('diagnostics/issues?days=7')).issues.filter((i: Problem) => i.status === 'open');
  setProblem = (signature: string, status: 'resolved' | 'ignored') =>
    this.call(`diagnostics/issues/${encodeURIComponent(signature)}`, 'PATCH', { status });

  usage = (days: number) => this.call(`usage/overview?days=${days}`);
}

export interface MapEdit {
  churchId: string;
  field: string;
  proposedValue: string;
  currentValue: string | null;
  churchName?: string;
  churchCity?: string;
  churchState?: string;
  churchShortId?: string;
  votes?: number;
  reviewVersion?: string;
  engine?: { outcome?: string; reasons?: string[] } | null;
}

export interface NewChurch {
  id: string;
  shortId?: string;
  name: string;
  address?: string;
  city?: string;
  state?: string;
  denomination?: string;
  website?: string;
  serviceTimes?: string;
}

export class HmcApi {
  constructor(private readonly env: Env) {}

  get configured(): boolean {
    return Boolean(this.env.HMC_MODERATOR_KEY && this.env.HMC_API);
  }

  private async call(path: string, body?: unknown): Promise<any> {
    const res = await this.env.HMC_API!.fetch(`https://api.heresmychurch.com/moderate/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-moderator-key': this.env.HMC_MODERATOR_KEY!, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return read(res, "Here's My Church");
  }

  pending = async (): Promise<{ edits: MapEdit[]; churches: NewChurch[] }> => {
    const all = await this.call('pending');
    return { edits: all.pendingSuggestions ?? [], churches: all.pendingChurches ?? [] };
  };
  decideEdit = (edit: MapEdit, approve: boolean) =>
    this.call(`${approve ? 'approve' : 'reject'}/suggestion`, {
      churchId: edit.churchId,
      field: edit.field,
      // Exactly what the reviewer read; a newer edit answers 409 instead of being decided unseen.
      ...(edit.reviewVersion ? { reviewVersion: edit.reviewVersion } : {}),
    });
  decideChurch = (id: string, approve: boolean) => this.call(`${approve ? 'approve' : 'reject'}/church`, { churchId: id });
}
