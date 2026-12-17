/**
 * Church applications — a church asking to join Harvous, and a Harvous admin answering.
 *
 * Its own file because it is the one place a signed-in stranger can start a church: the
 * applicant half takes nothing but their own request, and the admin half is
 * `requireHarvousAdmin` throughout. See server/utils/church-applications.ts for the lifecycle.
 *
 * Endpoints:
 *   GET  /api/church-applications/mine
 *   POST /api/church-applications                       — submit
 *   POST /api/church-applications/:id/withdraw
 *   POST /api/church-applications/intake                — the harvous.com form, server to server
 *   GET  /api/church-applications/directory-search      — /churches/start, before sign-in
 *   GET  /api/admin/church-applications?status=pending
 *   POST /api/admin/church-applications/:id/approve
 *   POST /api/admin/church-applications/:id/decline
 */
import { Hono } from 'hono';
import { db, first, Churches, eq } from '../db';
import { getAuthenticatedAuth, requireAuth, getAuth } from '../middleware/auth';
import { rateLimit } from '@/utils/rate-limit';
import { handleAPIError } from '@/utils/error-handling';
import { requireHarvousAdmin, getHarvousSystemUserId } from '../utils/harvous-admin';
import {
  approveApplication,
  cleanApplicationInput,
  declineApplication,
  latestApplicationFor,
  listApplications,
  submitApplication,
  withdrawApplication,
  type ApplicationStatus,
  type ChurchApplicationRow,
} from '../utils/church-applications';
import { HmcPartnerError, hmcSearchChurches } from '../utils/hmc-partner';
import { timingSafeEqual } from 'node:crypto';
import { claimSiteApplications, cleanSiteIntake, submitSiteApplication } from '../utils/church-applications';
import { isChurchRequestNotifyConfigured, notifyChurchRequest } from '../utils/church-application-notify';
import { createClerkClient } from '@clerk/backend';

const app = new Hono();

/** The applicant's name and email from Clerk, for the team's ping. Nulls when Clerk can't say. */
async function clerkContact(userId: string): Promise<{ name: string | null; email: string | null }> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { name: null, email: null };
  try {
    const user = await createClerkClient({ secretKey }).users.getUser(userId);
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || null;
    return { name, email: user.primaryEmailAddress?.emailAddress ?? null };
  } catch {
    return { name: null, email: null };
  }
}

/** Fire and forget: the request is saved; telling the team must never hold up or fail the response. */
function pingTeam(job: () => Promise<unknown>) {
  if (!isChurchRequestNotifyConfigured()) {
    console.warn('[church-request-notify] no email or Slack settings; the team was not told.');
    return;
  }
  void job().catch((error) => console.error('[church-request-notify]', error));
}

/** What an applicant sees of their own request. Never the admin's identity. */
function forApplicant(row: ChurchApplicationRow) {
  return {
    id: row.id,
    status: row.status,
    hmcChurchId: row.hmcChurchId,
    name: row.name,
    city: row.city,
    state: row.state,
    churchId: row.churchId,
    decisionNote: row.status === 'declined' ? row.decisionNote : null,
    // Their own answers, for the "What happens next" summary after sending.
    applicantRole: row.applicantRole,
    contactEmail: row.contactEmail,
    startWith: row.startWith,
    startWhen: row.startWhen,
    sundaySize: row.sundaySize,
    createdAt: row.createdAt,
  };
}

app.get('/api/church-applications/mine', requireAuth, async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    // A request they sent from harvous.com before they had an account becomes theirs here.
    await claimSiteApplications(auth.userId);
    const row = await latestApplicationFor(auth.userId);
    let church: { id: string; name: string; orgId: string } | null = null;
    if (row?.churchId) {
      church =
        first(
          await db
            .select({ id: Churches.id, name: Churches.name, orgId: Churches.orgId })
            .from(Churches)
            .where(eq(Churches.id, row.churchId))
            .limit(1),
        ) ?? null;
    }
    return c.json({ application: row ? forApplicant(row) : null, church });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/church-applications/mine', action: 'church_application_mine' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/church-applications', requireAuth, rateLimit('write'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const input = cleanApplicationInput(body);
    if (!input.ok) return c.json({ error: input.error, code: input.code }, 400);
    const result = await submitApplication(auth.userId, input.value);
    if (!result.ok) {
      return c.json({ error: result.error, code: result.code, church: result.church ?? null }, result.status);
    }
    const row = result.application;
    pingTeam(async () => {
      const contact = await clerkContact(auth.userId);
      await notifyChurchRequest({
        source: 'app',
        churchName: row.name,
        city: row.city,
        state: row.state,
        country: row.country,
        applicantName: contact.name,
        applicantRole: row.applicantRole,
        contactEmail: row.contactEmail ?? contact.email,
        hmcChurchId: row.hmcChurchId,
        notes: row.notes,
      });
    });
    return c.json({ application: forApplicant(row) });
  } catch (error) {
    if (error instanceof HmcPartnerError) return c.json({ error: error.message, code: error.code }, 502);
    const e = handleAPIError(error, { endpoint: '/api/church-applications', action: 'church_application_submit' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/church-applications/:id/withdraw', requireAuth, rateLimit('write'), async (c) => {
  try {
    const auth = getAuthenticatedAuth(c);
    const ok = await withdrawApplication(auth.userId, c.req.param('id') ?? '');
    if (!ok) return c.json({ error: 'No waiting request to withdraw', code: 'NOT_PENDING' }, 409);
    return c.json({ success: true });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/church-applications/[id]/withdraw', action: 'church_application_withdraw' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

// ─── From harvous.com ────────────────────────────────────────────────────────

/**
 * The site's Worker forwards each church-interest submission here, after saving its own copy.
 * Server to server only: a shared secret (`HARVOUS_SITE_INTAKE_SECRET`, the same value set on the
 * harvous.com Worker), compared in constant time. Unset → 503, so a misconfigured deploy is loud
 * on the site's side instead of silently accepting anyone.
 */
function intakeSecretMatches(provided: string | undefined): boolean {
  const expected = process.env.HARVOUS_SITE_INTAKE_SECRET?.trim();
  const given = provided?.split(',')[0]?.trim();
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

app.post('/api/church-applications/intake', rateLimit('write'), async (c) => {
  try {
    if (!process.env.HARVOUS_SITE_INTAKE_SECRET?.trim()) {
      return c.json({ error: 'Intake not configured', code: 'INTAKE_NOT_CONFIGURED' }, 503);
    }
    if (!intakeSecretMatches(c.req.header('x-harvous-intake-secret'))) {
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const input = cleanSiteIntake(body);
    if (!input.ok) return c.json({ error: input.error, code: 'BAD_REQUEST' }, 400);
    const result = await submitSiteApplication(input.value);
    if (!result.ok) return c.json({ error: result.error, code: result.code }, result.status);
    // The same email asking again while their request waits is not news. A second person from a
    // church that is already waiting (duplicate with no id of their own) is.
    if (!result.duplicate || !result.id) {
      const v = input.value;
      pingTeam(() =>
        notifyChurchRequest({
          source: 'site',
          churchName: v.churchName,
          city: v.churchCity,
          state: v.churchState,
          country: v.churchCountry,
          applicantName: v.applicantName,
          applicantRole: v.applicantRole,
          contactEmail: v.contactEmail,
          hmcChurchId: v.hmcChurchId,
          notes: v.notes,
          sameChurchWaiting: result.duplicate,
        }),
      );
    }
    return c.json({ ok: true, id: result.id || null, duplicate: result.duplicate });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/church-applications/intake', action: 'church_application_intake' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

/**
 * Here's My Church search for /churches/start, where staff find their church before they have
 * an account. The signed-in twin is /api/user/churches/hmc/search; this one is the same partner
 * lookup with no account, so it is held to the stricter write budget per IP (the partner key's
 * quota is what it spends) and returns at most ten rows.
 */
app.get('/api/church-applications/directory-search', rateLimit('write'), async (c) => {
  try {
    const q = String(c.req.query('q') ?? '').slice(0, 80);
    const state = String(c.req.query('state') ?? '').slice(0, 8);
    const results = await hmcSearchChurches({ q, state, limit: 10 });
    return c.json({ success: true, results, query: q.trim() });
  } catch (error) {
    if (error instanceof HmcPartnerError) {
      return c.json({ error: error.message, code: error.code }, error.status as 400 | 429 | 502 | 503);
    }
    const e = handleAPIError(error, {
      endpoint: '/api/church-applications/directory-search',
      action: 'church_application_directory_search',
    });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

// ─── Admin ───────────────────────────────────────────────────────────────────

const STATUSES: ApplicationStatus[] = ['pending', 'approved', 'declined', 'withdrawn'];

app.get('/api/admin/church-applications', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const raw = (c.req.query('status') ?? 'pending') as ApplicationStatus;
    const status = STATUSES.includes(raw) ? raw : 'pending';
    return c.json({ applications: await listApplications(status) });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/admin/church-applications', action: 'list_church_applications' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/admin/church-applications/:id/approve', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const adminUserId = getAuth(c)?.userId ?? getHarvousSystemUserId();
    const result = await approveApplication({ id: c.req.param('id'), adminUserId });
    if (!result.ok) return c.json({ error: result.error, code: result.code }, result.status);
    return c.json({
      success: true,
      church: result.church,
      seededServiceTimes: result.seededServiceTimes,
      alreadyPickedCount: result.alreadyPickedCount,
    });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/admin/church-applications/[id]/approve', action: 'approve_church_application' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/admin/church-applications/:id/decline', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const body = (await c.req.json().catch(() => ({}))) as { note?: unknown };
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null;
    const adminUserId = getAuth(c)?.userId ?? getHarvousSystemUserId();
    const ok = await declineApplication({ id: c.req.param('id'), adminUserId, note });
    if (!ok) return c.json({ error: 'That request was already decided', code: 'NOT_PENDING' }, 409);
    return c.json({ success: true });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/admin/church-applications/[id]/decline', action: 'decline_church_application' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

export default app;
