import { clip, plain } from './words';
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

/** A church's details by name, as forms hold them: lists joined by commas, the address as JSON. */
export type MapFields = Record<string, string>;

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
  /** Every value people sent for this field. */
  submissions?: { value: string; count: number }[];
  /** The tools they came from, as those name themselves. */
  clients?: string[];
  /** Visitors' votes already put it on the map; `currentValue` is what it replaced. */
  alreadyApplied?: boolean;
  reviewVersion?: string;
  engine?: { outcome?: string; reasons?: { detail?: string }[] } | null;
  /** HQ's own, once decided: how to take it back, or that it was turned down. */
  undo?: { restore?: boolean; hide?: boolean; was?: MapFields; now?: MapFields };
  rejected?: boolean;
}

/** Where a church was before it moved; another may meet there now. */
export interface MovedChurch {
  churchId: string;
  name: string;
  address?: string;
  city?: string;
  state?: string;
}

export interface ChurchOnMap {
  id: string;
  shortId: string;
  country: string;
  state: string;
  lat?: number;
  lng?: number;
  fields: MapFields;
  claimed?: boolean;
  /** Why it was taken off the map, when it was. */
  hidden?: string;
  listingStatus?: string;
  lastVerified?: number;
}

export interface Similar {
  id: string;
  name: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  shortId?: string;
  denomination?: string;
  reasons?: string[];
}

export interface HiddenChurch {
  churchId: string;
  name: string;
  city?: string;
  state?: string;
  reason: string;
  hiddenAt: number;
}

export interface History {
  action: string;
  field: string | null;
  old_value: unknown;
  new_value: unknown;
  actor_type: string | null;
  created_at: string;
}

export interface Evidence {
  verdict: string;
  reason: string;
  quote?: string | null;
  sourceUrl?: string | null;
}

export interface NewChurch {
  id: string;
  shortId?: string;
  name: string;
  address?: string;
  city?: string;
  state?: string;
  denomination?: string;
  phone?: string;
  website?: string;
  serviceTimes?: string;
}

export class HmcApi {
  constructor(private readonly env: Env) {}

  get configured(): boolean {
    return Boolean(this.env.HMC_API);
  }

  private async call(path: string, body?: unknown): Promise<any> {
    const res = await this.env.HMC_API!.fetch(`https://api.heresmychurch.com/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return read(res, "Here's My Church");
  }

  pending = async (): Promise<{ edits: MapEdit[]; churches: NewChurch[]; moved: MovedChurch[] }> => {
    const all = await this.call('moderate/pending');
    return { edits: all.pendingSuggestions ?? [], churches: all.pendingChurches ?? [], moved: all.pendingReverifyChurches ?? [] };
  };
  decideEdit = (edit: MapEdit, approve: boolean, value?: string): Promise<{ before?: string; after?: string; hidden?: boolean }> =>
    this.call(`moderate/${approve ? 'approve' : 'reject'}/suggestion`, {
      churchId: edit.churchId,
      field: edit.field,
      ...(value === undefined ? {} : { value }),
      // Exactly what the reviewer read; a newer edit answers 409 instead of being decided unseen.
      ...(edit.reviewVersion ? { reviewVersion: edit.reviewVersion } : {}),
    });
  decideChurch = (id: string, approve: boolean) => this.call(`moderate/${approve ? 'approve' : 'reject'}/church`, { churchId: id });

  church = async (id: string): Promise<ChurchOnMap> => (await this.call(`moderate/church/${encodeURIComponent(id)}`)).church;
  search = async (words: string): Promise<Similar[]> => (await this.call(`churches/search?limit=8&q=${encodeURIComponent(words.slice(0, 120))}`)).results ?? [];
  /** `was` is what the reviewer saw: a field that changed since answers 409, and nothing is written. */
  edit = (churchId: string, fields: MapFields, was?: MapFields): Promise<{ church: ChurchOnMap; before: MapFields; after: MapFields; errors: { field: string; error: string }[]; note?: string }> =>
    this.call('moderate/church/edit', { churchId, fields, ...(was ? { was } : {}) });
  /** The church, or the ones already there that look like it. */
  add = (church: Record<string, unknown>): Promise<{ church?: ChurchOnMap; similar?: Similar[] }> => this.call('moderate/church/add', church);
  hide = (churchId: string, reason: string): Promise<{ church: ChurchOnMap }> => this.call('moderate/church/hide', { churchId, reason });
  restore = (churchId: string) => this.call('moderate/restore', { churchId });
  hidden = async (): Promise<HiddenChurch[]> => (await this.call('moderate/hidden')).hidden;
  history = async (churchId: string): Promise<History[]> => (await this.call(`audit/church/${encodeURIComponent(churchId)}?limit=15`)).entries;
  evidence = async (edit: MapEdit): Promise<Evidence> =>
    (await this.call('moderate/evidence', { churchId: edit.churchId, field: edit.field, proposedValue: edit.proposedValue })).evidence;
}

export function failure(error: unknown): string {
  if (error instanceof AppError) return `That didn't go through: ${plain(clip(error.message, 300))}.`.replace(/([.!?])\.$/, '$1');
  console.error('[hq]', error);
  return "That didn't go through. Nothing was changed as far as HQ knows; try again in a minute.";
}
