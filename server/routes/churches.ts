/**
 * Church-org admin provisioning endpoints (phase 1 — fully dark).
 *
 * All endpoints are requireHarvousAdmin-gated; there is no user-facing
 * church surface yet. The pilot flow: create the Clerk Organization
 * manually in the Clerk dashboard (staff/volunteers only, ≤ CLERK_ORG_STAFF_CAP —
 * congregants are NEVER Clerk org members), then register it here. Sync-staff
 * refuses rosters over that cap (CLERK_ORG_MEMBER_LIMIT).
 *
 * Endpoints:
 *   GET  /api/admin/churches                          — list + space counts
 *   GET  /api/admin/churches/hmc-interest             — aggregate My Church HMC picks (outreach demand)
 *   GET  /api/admin/churches/hmc/search               — proxy Here’s My Church partner search
 *   POST /api/admin/churches                          — register a church (optional hmcChurchId link)
 *   POST /api/admin/churches/:churchId/update         — edit details / link or unlink HMC
 *   POST /api/admin/churches/:churchId/refresh-hmc    — refresh denorm name/city/state from HMC
 *   POST /api/admin/hmc/sync-denorm                   — poll HMC change feed; refresh linked denorm
 *   POST /api/admin/churches/:churchId/deactivate     — flip isActive off (inert kill-switch; spaces untouched)
 *   POST /api/admin/churches/:churchId/reactivate     — flip isActive on
 *   POST /api/admin/churches/:churchId/spaces         — create an org-owned broadcast space (type='public' + orgId)
 *   POST /api/admin/churches/:churchId/sync-staff     — sync Clerk org members → 'leader' rows on org spaces
 *   GET  /api/admin/churches/:churchId                — one church's page: health, plan, staff, channels, notes, invoices
 *   POST /api/admin/churches/:churchId/notes          — add a concierge note
 *   POST /api/admin/churches/:churchId/invoices       — record an invoice sent (and maybe paid)
 *   POST /api/admin/churches/:churchId/invoices/:invoiceId/paid — set or clear its paid date
 *
 * This file contains the first code paths that write Churches rows and set
 * Spaces.orgId. Org-owned spaces are already handled by the groundwork:
 * excluded from personal owned-space counts (tier-limits.ts) and exempt from
 * the 30-person cap when type='public' — so no add-on/limit checks run here.
 */

import { Hono } from 'hono';
import { db, first, Spaces, SpaceMemberships, Churches, eq, and, ne, isNull, nowISO } from '../db';
import { requireHarvousAdmin, getHarvousSystemUserId } from '../utils/harvous-admin';
import { getAuth } from '../middleware/auth';
import {
  ClerkOrgError,
  fetchClerkOrganization,
  fetchClerkOrganizations,
  fetchClerkOrgMemberships,
  isValidClerkOrgId,
} from '../utils/clerk-org';
import { syncChurchStaffForOrg } from '../utils/church-staff-sync';
import { deriveChurchCountry } from '../utils/church-country';
import { getThreadGradientCSS } from '@/utils/colors';
import { serializeSpaceCoverForDb, spaceCoverFromThreadColor } from '@/utils/space-cover';
import { validateTitle, validateColor } from '@/utils/validation';
import { generateSpaceId } from '@/utils/ids';
import { handleAPIError } from '@/utils/error-handling';
import { runHmcDenormSync } from '../utils/hmc-denorm-sync';
import {
  HmcPartnerError,
  hmcDenormFields,
  hmcGetChurchByIdForDenorm,
  isHmcConfigured,
  hmcSearchChurches,
} from '../utils/hmc-partner';
import { listHmcChurchInterest } from '../utils/hmc-church-interest';
import { churchAttention, loadChurchHealth } from '../utils/church-admin-health';
import { CHURCH_PLAN_SLUG, churchSponsorship, extendedPilotUntil } from '../utils/church-entitlement';
import {
  RecordsNotReadyError,
  addChurchInvoice,
  addChurchNote,
  cleanInvoiceInput,
  cleanNoteInput,
  lastNoteAtByChurch,
  listChurchInvoices,
  listChurchNotes,
  needsYouReasons,
  setChurchInvoicePaid,
} from '../utils/church-admin-records';
import { churchJoinUrl, findLiveJoinLink } from '../utils/church-join-link';
import { getPublicAppOrigin } from '../utils/public-app-origin';
import { churchPlans } from '@/lib/billing-plans';
import { ChurchApplications, UserMetadata, inArray, desc } from '../db';

const app = new Hono();

function hmcErrorResponse(c: any, error: unknown) {
  if (error instanceof HmcPartnerError) {
    return c.json({ error: error.message, code: error.code }, error.status as 400 | 401 | 403 | 404 | 429 | 500 | 502 | 503 | 504);
  }
  return null;
}

function clerkErrorResponse(c: any, error: unknown) {
  if (error instanceof ClerkOrgError) {
    if (error.code === 'CLERK_ORGS_NOT_ENABLED') {
      return c.json({
        error: 'Clerk Organizations is not enabled for this instance — enable it in the Clerk dashboard first',
        code: 'CLERK_ORGS_NOT_ENABLED',
      }, 422);
    }
    return c.json({ error: 'Clerk is unavailable — try again', code: 'CLERK_UNAVAILABLE' }, 502);
  }
  return null;
}

// ─── GET /api/admin/churches ────────────────────────────────────────────────
app.get('/api/admin/churches', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churches = await db.select().from(Churches).orderBy(Churches.createdAt);

    // Per-church org-space counts (small admin list; churches are few)
    const [rows, health] = await Promise.all([
      Promise.all(
        churches.map(async (church) => {
          const spaces = await db
            .select({ id: Spaces.id })
            .from(Spaces)
            .where(and(eq(Spaces.orgId, church.orgId), isNull(Spaces.deletedAt)));
          return { ...church, spaceCount: spaces.length };
        }),
      ),
      loadChurchHealth(churches),
    ]);

    const now = new Date();
    const lastNotes = await lastNoteAtByChurch(churches.map((church) => church.id));
    return c.json({
      success: true,
      /** False until Polar has the church products, so a church cannot pay when its pilot ends. */
      billingReady: churchPlans().length > 0,
      churches: rows.reverse().map((church) => {
        const h = health.get(church.id) ?? null;
        const attention = h ? churchAttention(church, h, now) : [];
        const lastNoteAt = lastNotes.get(church.id) ?? null;
        return { ...church, health: h, attention, lastNoteAt, needsYou: needsYouReasons(attention, lastNoteAt, now) };
      }),
    });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches', action: 'list_churches' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── GET /api/admin/churches/hmc-interest ───────────────────────────────────
/**
 * Outreach demand: churches users picked in Settings → My Church (HMC ids).
 * Counts + denorm name/location only — no congregant PII.
 */
app.get('/api/admin/churches/hmc-interest', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const interest = await listHmcChurchInterest();
    return c.json({ success: true, interest });
  } catch (error: any) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/hmc-interest',
      action: 'list_hmc_interest',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── GET /api/admin/churches/hmc/search ─────────────────────────────────────
app.get('/api/admin/churches/hmc/search', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const q = String(c.req.query('q') ?? '');
    const state = String(c.req.query('state') ?? '');
    const limitRaw = Number(c.req.query('limit') ?? 20);
    const results = await hmcSearchChurches({
      q,
      state,
      limit: Number.isFinite(limitRaw) ? limitRaw : 20,
    });
    return c.json({ success: true, results, query: q.trim() });
  } catch (error: any) {
    const hmc = hmcErrorResponse(c, error);
    if (hmc) return hmc;
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/hmc/search',
      action: 'hmc_search',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── GET /api/admin/churches/clerk-orgs ─────────────────────────────────────
/**
 * Clerk organizations available to register, for the admin picker. Churches are
 * onboarded manually, so the admin selects an org by name rather than pasting
 * an opaque org_ id. Already-registered orgs are flagged, not hidden, so the
 * picker explains why one isn't selectable.
 */
app.get('/api/admin/churches/clerk-orgs', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    let orgs;
    try {
      orgs = await fetchClerkOrganizations();
    } catch (error) {
      const resp = clerkErrorResponse(c, error);
      if (resp) return resp;
      throw error;
    }

    const registered = new Set(
      (await db.select({ orgId: Churches.orgId }).from(Churches)).map((row) => row.orgId),
    );

    return c.json({
      success: true,
      orgs: orgs.map((org) => ({ ...org, registered: registered.has(org.id) })),
    });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches/clerk-orgs', action: 'list_clerk_orgs' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST /api/admin/churches ───────────────────────────────────────────────
app.post('/api/admin/churches', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const body = await c.req.json().catch(() => ({} as any));
    const orgId = typeof body.orgId === 'string' ? body.orgId.trim() : '';
    const hmcChurchIdRaw =
      typeof body.hmcChurchId === 'string' ? body.hmcChurchId.trim() || null : null;
    let name = typeof body.name === 'string' ? body.name.trim() : '';
    let city = typeof body.city === 'string' ? body.city.trim() || null : null;
    let state = typeof body.state === 'string' ? body.state.trim() || null : null;
    let country = typeof body.country === 'string' ? body.country.trim() || null : null;
    let hmcChurchId: string | null = null;

    if (!isValidClerkOrgId(orgId)) {
      return c.json({ error: 'orgId must be a Clerk organization id (org_…)', code: 'INVALID_ORG_ID' }, 400);
    }

    if (hmcChurchIdRaw) {
      const hmc = await hmcGetChurchByIdForDenorm(hmcChurchIdRaw);
      if (!hmc) return c.json({ error: 'Here’s My Church record not found', code: 'HMC_CHURCH_NOT_FOUND' }, 404);
      const denorm = hmcDenormFields(hmc);
      hmcChurchId = hmc.id;
      name = denorm.name;
      city = denorm.city;
      state = denorm.state;
      country = denorm.country;
    }

    /*
      Fill the country from the region when nobody gave one — 'IA' is 'US'.
      After the HMC branch on purpose: a linked church already has it from the
      same mapper, and this catches the manually registered ones that would
      otherwise store null and leave the settings picker unable to shortlist.
    */
    country = deriveChurchCountry(country, state);

    const titleValidation = validateTitle(name, true);
    if (!titleValidation.isValid) return c.json({ error: titleValidation.error, code: titleValidation.code }, 400);

    const existing = first(await db.select({ id: Churches.id }).from(Churches).where(eq(Churches.orgId, orgId)).limit(1));
    if (existing) return c.json({ error: 'A church is already registered for this organization', code: 'CHURCH_EXISTS' }, 409);

    if (hmcChurchId) {
      const hmcTaken = first(
        await db
          .select({ id: Churches.id })
          .from(Churches)
          .where(eq(Churches.hmcChurchId, hmcChurchId))
          .limit(1),
      );
      if (hmcTaken) {
        return c.json({ error: 'Another church is already linked to this Here’s My Church record', code: 'HMC_ALREADY_LINKED' }, 409);
      }
    }

    // Verify the org actually exists in Clerk before registering. Fail closed:
    // the admin created it in the dashboard moments ago, so a retry is cheap.
    let clerkOrg;
    try {
      clerkOrg = await fetchClerkOrganization(orgId);
    } catch (error) {
      const resp = clerkErrorResponse(c, error);
      if (resp) return resp;
      throw error;
    }
    if (!clerkOrg) return c.json({ error: 'No Clerk organization found with that id', code: 'CLERK_ORG_NOT_FOUND' }, 422);

    const now = nowISO();
    // The secret-bearer admin path has no userId — fall back to the system user for the audit anchor.
    const createdBy = getAuth(c)?.userId ?? getHarvousSystemUserId();

    const church = first(await db.insert(Churches).values({
      id: `chur_${crypto.randomUUID()}`,
      orgId,
      hmcChurchId,
      name,
      city,
      state,
      country,
      createdBy,
      billingPlan: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }).returning())!;

    // Echo Clerk's own name so the admin can eyeball a mismatch with the registered name.
    return c.json({ success: true, church, clerkOrg: { name: clerkOrg.name, slug: clerkOrg.slug } });
  } catch (error: any) {
    const hmc = hmcErrorResponse(c, error);
    if (hmc) return hmc;
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches', action: 'register_church' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST /api/admin/churches/:churchId/update ──────────────────────────────
/**
 * Edit registered church display fields / HMC link. Org id is immutable.
 * When linked to HMC, name/city/state are SoT from HMC — manual edits rejected.
 */
app.post('/api/admin/churches/:churchId/update', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const existing = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!existing) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);

    const body = await c.req.json().catch(() => ({} as any));
    const patch: {
      hmcChurchId?: string | null;
      name?: string;
      city?: string | null;
      state?: string | null;
      country?: string | null;
      updatedAt: Date;
    } = { updatedAt: nowISO() };

    const linkingHmc =
      body.hmcChurchId !== undefined &&
      typeof body.hmcChurchId === 'string' &&
      body.hmcChurchId.trim() !== '';
    const unlinkingHmc =
      body.hmcChurchId !== undefined &&
      (body.hmcChurchId === null ||
        (typeof body.hmcChurchId === 'string' && body.hmcChurchId.trim() === ''));

    if (linkingHmc) {
      const hmc = await hmcGetChurchByIdForDenorm(String(body.hmcChurchId).trim());
      if (!hmc) return c.json({ error: 'Here’s My Church record not found', code: 'HMC_CHURCH_NOT_FOUND' }, 404);
      const taken = first(
        await db
          .select({ id: Churches.id })
          .from(Churches)
          .where(and(eq(Churches.hmcChurchId, hmc.id), ne(Churches.id, churchId)))
          .limit(1),
      );
      if (taken) {
        return c.json(
          { error: 'Another church is already linked to this Here’s My Church record', code: 'HMC_ALREADY_LINKED' },
          409,
        );
      }
      const denorm = hmcDenormFields(hmc);
      patch.hmcChurchId = hmc.id;
      patch.name = denorm.name;
      patch.city = denorm.city;
      patch.state = denorm.state;
      patch.country = denorm.country;
    } else if (unlinkingHmc) {
      patch.hmcChurchId = null;
    }

    const willBeLinked = linkingHmc || (!unlinkingHmc && Boolean(existing.hmcChurchId));
    const touchingDenorm =
      body.name !== undefined ||
      body.city !== undefined ||
      body.state !== undefined ||
      body.country !== undefined;

    if (willBeLinked && touchingDenorm && !linkingHmc) {
      return c.json(
        {
          error: 'Name and location are managed by Here’s My Church while linked — refresh or unlink first',
          code: 'HMC_LINKED_READONLY',
        },
        400,
      );
    }

    if (!willBeLinked || linkingHmc) {
      if (body.name !== undefined && !linkingHmc) {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const titleValidation = validateTitle(name, true);
        if (!titleValidation.isValid) {
          return c.json({ error: titleValidation.error, code: titleValidation.code }, 400);
        }
        patch.name = name;
      }
      if (body.city !== undefined && !linkingHmc) {
        patch.city = typeof body.city === 'string' ? body.city.trim() || null : null;
      }
      if (body.state !== undefined && !linkingHmc) {
        patch.state = typeof body.state === 'string' ? body.state.trim() || null : null;
      }
      if (body.country !== undefined && !linkingHmc) {
        patch.country = typeof body.country === 'string' ? body.country.trim() || null : null;
      }
    }

    if (
      patch.hmcChurchId === undefined &&
      patch.name === undefined &&
      patch.city === undefined &&
      patch.state === undefined &&
      patch.country === undefined
    ) {
      return c.json({ error: 'No fields to update', code: 'EMPTY_PATCH' }, 400);
    }

    /*
      Derive the country from the *resulting* row, not the patch: a church whose
      state is unchanged but whose country is null still gets filled, so any
      ordinary edit heals a row the backfill missed. Only assigned when it
      actually changes, so this never turns a no-op edit into a write.
    */
    const nextState = patch.state !== undefined ? patch.state : existing.state;
    const nextCountry = patch.country !== undefined ? patch.country : existing.country;
    const derivedCountry = deriveChurchCountry(nextCountry, nextState);
    if (derivedCountry !== nextCountry) patch.country = derivedCountry;

    const church = first(
      await db.update(Churches).set(patch).where(eq(Churches.id, churchId)).returning(),
    )!;
    return c.json({ success: true, church });
  } catch (error: any) {
    const hmc = hmcErrorResponse(c, error);
    if (hmc) return hmc;
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/[churchId]/update',
      action: 'update_church',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST /api/admin/churches/:churchId/refresh-hmc ─────────────────────────
app.post('/api/admin/churches/:churchId/refresh-hmc', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const existing = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!existing) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    if (!existing.hmcChurchId) {
      return c.json({ error: 'Church is not linked to Here’s My Church', code: 'HMC_NOT_LINKED' }, 400);
    }

    const hmc = await hmcGetChurchByIdForDenorm(existing.hmcChurchId);
    if (!hmc) return c.json({ error: 'Here’s My Church record not found', code: 'HMC_CHURCH_NOT_FOUND' }, 404);
    const denorm = hmcDenormFields(hmc);
    const church = first(
      await db
        .update(Churches)
        .set({
          hmcChurchId: hmc.id,
          name: denorm.name,
          city: denorm.city,
          state: denorm.state,
          country: denorm.country,
          updatedAt: nowISO(),
        })
        .where(eq(Churches.id, churchId))
        .returning(),
    )!;
    return c.json({ success: true, church });
  } catch (error: any) {
    const hmc = hmcErrorResponse(c, error);
    if (hmc) return hmc;
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/[churchId]/refresh-hmc',
      action: 'refresh_hmc',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST/GET /api/admin/hmc/sync-denorm ─────────────────────────────────────
// Cron (Bearer HMC_SYNC_CRON_SECRET) or Harvous admin: poll HMC change feed and
// refresh UserMetadata / Churches denorm for linked dirty ids.
async function handleHmcSyncDenorm(c: any) {
  const authHeader = (c.req.header('authorization') ?? c.req.header('Authorization') ?? '')
    .split(',')[0]
    .trim();
  const expectedToken = process.env.HMC_SYNC_CRON_SECRET?.trim();
  const hasValidToken = !!expectedToken && authHeader === `Bearer ${expectedToken}`;

  if (!hasValidToken) {
    const gate = await requireHarvousAdmin(c);
    if (gate) return gate;
  }

  if (!isHmcConfigured()) {
    return c.json(
      { error: 'Here’s My Church partner API is not configured', code: 'HMC_NOT_CONFIGURED' },
      503,
    );
  }

  try {
    const result = await runHmcDenormSync();
    return c.json({ success: true, ...result });
  } catch (error: unknown) {
    const hmc = hmcErrorResponse(c, error);
    if (hmc) return hmc;
    console.error('[admin hmc sync-denorm]', error);
    return c.json({ error: 'Failed to sync HMC denorm' }, 500);
  }
}

app.post('/api/admin/hmc/sync-denorm', handleHmcSyncDenorm);
app.get('/api/admin/hmc/sync-denorm', handleHmcSyncDenorm);

// ─── POST /api/admin/churches/:churchId/deactivate | /reactivate ────────────
async function setChurchActive(c: any, active: boolean) {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const church = first(await db.update(Churches)
      .set({ isActive: active, updatedAt: nowISO() })
      .where(eq(Churches.id, churchId))
      .returning());
    if (!church) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    return c.json({ success: true, church });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/active', action: 'set_church_active' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
}

app.post('/api/admin/churches/:churchId/deactivate', (c) => setChurchActive(c, false));
app.post('/api/admin/churches/:churchId/reactivate', (c) => setChurchActive(c, true));

// ─── POST /api/admin/churches/:churchId/pilot ───────────────────────────────
/**
 * Set or clear the concierge-pilot window — how a church gets to "try" before
 * it pays. `days` extends from now; `null` ends the pilot immediately.
 *
 * Deliberately does not touch `billingPlan`: a paying church is sponsored
 * regardless, and a pilot alongside a plan is harmless (paid wins in
 * `churchSponsorship`).
 */
app.post('/api/admin/churches/:churchId/pilot', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const body = await c.req.json().catch(() => ({} as any));

    let pilotUntil: Date | null = null;
    if (body.days !== null && body.days !== undefined) {
      const days = Number(body.days);
      if (!Number.isFinite(days) || days <= 0 || days > 365) {
        return c.json({ error: 'days must be between 1 and 365, or null to end', code: 'INVALID_PILOT_DAYS' }, 400);
      }
      const existing = first(
        await db.select({ pilotUntil: Churches.pilotUntil }).from(Churches).where(eq(Churches.id, churchId)).limit(1),
      );
      if (!existing) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
      pilotUntil = extendedPilotUntil(existing.pilotUntil, days);
    }

    const church = first(
      await db
        .update(Churches)
        .set({ pilotUntil, updatedAt: nowISO() })
        .where(eq(Churches.id, churchId))
        .returning(),
    );
    if (!church) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);

    return c.json({ success: true, church, sponsorship: churchSponsorship(church) });
  } catch (error: any) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/[churchId]/pilot',
      action: 'set_church_pilot',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

/**
 * Mark a church paid (or not) by hand — a church that pays by invoice.
 *
 * `billingPlan` used to have exactly one writer, the Polar webhook, so an
 * invoice-paying church read "pilot" forever and nothing told a paying
 * customer from a trial. This is the concierge counterpart: it writes the same
 * columns with `billingStatus='manual'` and no subscription id.
 *
 * Refuses a church Polar is managing (it has a subscription id): the webhook
 * owns that row, and a hand edit would be undone by the next event or would
 * undo a real cancellation. End the Polar subscription first.
 */
app.post('/api/admin/churches/:churchId/billing', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const body = await c.req.json().catch(() => ({} as any));
    if (typeof body.paid !== 'boolean') {
      return c.json({ error: 'paid (boolean) is required', code: 'BAD_REQUEST' }, 400);
    }

    const existing = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!existing) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    if (existing.billingSubscriptionId) {
      return c.json({
        error: 'This church is billed through Polar. Change it there, not by hand.',
        code: 'CHURCH_BILLED_BY_POLAR',
      }, 409);
    }

    const now = new Date();
    const church = first(
      await db
        .update(Churches)
        .set({
          billingPlan: body.paid ? CHURCH_PLAN_SLUG : null,
          billingStatus: body.paid ? 'manual' : null,
          billingPlanUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(Churches.id, churchId))
        .returning(),
    )!;

    return c.json({ success: true, church, sponsorship: churchSponsorship(church) });
  } catch (error: any) {
    const standardError = handleAPIError(error, {
      endpoint: '/api/admin/churches/[churchId]/billing',
      action: 'set_church_billing_manual',
    });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST /api/admin/churches/:churchId/spaces ──────────────────────────────
/**
 * Creates an org-owned broadcast space: type='public', orgId = church.orgId.
 * Spaces.userId is the explicit designated staff owner (validated as a
 * current Clerk org member) — never the Harvous system user, so ownership
 * never needs migrating when the church takes over administration.
 */
app.post('/api/admin/churches/:churchId/spaces', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const church = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!church) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    if (!church.isActive || church.deletedAt) {
      return c.json({ error: 'Church is not active', code: 'CHURCH_INACTIVE' }, 409);
    }

    const body = await c.req.json().catch(() => ({} as any));
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() || null : null;
    const color = typeof body.color === 'string' && body.color ? body.color : 'paper';
    const ownerUserId = typeof body.ownerUserId === 'string' ? body.ownerUserId.trim() : '';

    const titleValidation = validateTitle(title, true);
    if (!titleValidation.isValid) return c.json({ error: titleValidation.error, code: titleValidation.code }, 400);
    const colorValidation = validateColor(color);
    if (!colorValidation.isValid) return c.json({ error: colorValidation.error, code: colorValidation.code }, 400);
    if (!ownerUserId) return c.json({ error: 'ownerUserId is required', code: 'OWNER_REQUIRED' }, 400);

    let staff;
    try {
      staff = await fetchClerkOrgMemberships(church.orgId);
    } catch (error) {
      const resp = clerkErrorResponse(c, error);
      if (resp) return resp;
      throw error;
    }
    if (!staff.some((m) => m.userId === ownerUserId)) {
      return c.json({ error: 'ownerUserId is not a member of the Clerk organization', code: 'OWNER_NOT_IN_ORG' }, 422);
    }

    const capitalizedTitle = title.charAt(0).toUpperCase() + title.slice(1);
    const cover = spaceCoverFromThreadColor(color);
    const { coverBgLight, coverBgDark } = serializeSpaceCoverForDb(cover);
    const now = nowISO();

    // No add-on/limit checks: org-sponsored spaces bill to the church and are
    // excluded from personal owned counts; public spaces are cap-exempt.
    const space = await db.transaction(async (tx) => {
      const created = first(await tx.insert(Spaces).values({
        id: generateSpaceId(),
        title: capitalizedTitle,
        description,
        color,
        backgroundGradient: getThreadGradientCSS(color),
        coverBgLight,
        coverBgDark,
        userId: ownerUserId,
        type: 'public',
        orgId: church.orgId,
        isPublic: false,
        isFeatured: false,
        isActive: true,
        order: 0,
        createdAt: now,
        updatedAt: now,
      }).returning())!;

      await tx.insert(SpaceMemberships).values({
        id: `smem_${crypto.randomUUID()}`,
        spaceId: created.id,
        userId: ownerUserId,
        role: 'owner',
        joinedAt: now,
        createdAt: now,
      });

      return created;
    });

    return c.json({ success: true, space });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/spaces', action: 'create_church_space' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── POST /api/admin/churches/:churchId/sync-staff ──────────────────────────
/**
 * Reads the Clerk org roster and reconciles SpaceMemberships on every
 * org-owned space: staff → 'leader' rows (insert/promote), departed staff
 * 'leader' rows removed. Invariants: the Spaces.userId owner row is never
 * demoted or removed (healed if missing), and 'member' rows are never
 * touched — they are future congregant followers, not staff. Manual button
 * only in phase 1; never mutates when the Clerk fetch fails.
 */
app.post('/api/admin/churches/:churchId/sync-staff', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const church = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!church) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    if (!church.isActive || church.deletedAt) {
      return c.json({ error: 'Church is not active', code: 'CHURCH_INACTIVE' }, 409);
    }

    let result;
    try {
      result = await syncChurchStaffForOrg(church.orgId);
    } catch (error) {
      const resp = clerkErrorResponse(c, error);
      if (resp) return resp;
      throw error;
    }

    if (!result.ok) {
      return c.json(
        {
          error: `This Clerk org has ${result.staffCount} members; Church base allows ${result.limit} staff. Remove members in Clerk, or use Unlimited staff (requires Clerk Enhanced) when that add-on ships.`,
          code: result.code,
          staffCount: result.staffCount,
          limit: result.limit,
        },
        409,
      );
    }

    return c.json({
      success: true,
      staffCount: result.staffCount,
      spaces: result.spaces,
      warnings: result.warnings,
    });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/sync-staff', action: 'sync_church_staff' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

// ─── GET /api/admin/churches/:churchId ──────────────────────────────────────
/**
 * Everything the admin's page for one church shows. Staff come from the Clerk org (names and
 * emails from UserMetadata, so a concierge can write to them); a Clerk outage leaves the list
 * empty with `staffError` rather than failing the page.
 */
app.get('/api/admin/churches/:churchId', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;

  try {
    const churchId = c.req.param('churchId');
    const church = first(await db.select().from(Churches).where(eq(Churches.id, churchId)).limit(1));
    if (!church) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);

    const now = new Date();
    const [healthMap, channels, notes, invoices, joinLink, approvedRows] = await Promise.all([
      loadChurchHealth([church]),
      db
        .select({ id: Spaces.id, title: Spaces.title, type: Spaces.type, createdAt: Spaces.createdAt })
        .from(Spaces)
        .where(and(eq(Spaces.orgId, church.orgId), isNull(Spaces.deletedAt))),
      listChurchNotes(church.id),
      listChurchInvoices(church.id),
      findLiveJoinLink(church.id).catch(() => null),
      db
        .select()
        .from(ChurchApplications)
        .where(eq(ChurchApplications.churchId, church.id))
        .orderBy(desc(ChurchApplications.createdAt))
        .limit(5)
        .catch(() => []),
    ]);
    const health = healthMap.get(church.id) ?? null;
    const attention = health ? churchAttention(church, health, now) : [];

    let staffError: string | null = null;
    let staff: Array<{ userId: string; role: string; name: string | null; email: string | null }> = [];
    try {
      const members = await fetchClerkOrgMemberships(church.orgId);
      const ids = members.map((m) => m.userId);
      const meta = ids.length
        ? await db
            .select({
              userId: UserMetadata.userId,
              firstName: UserMetadata.firstName,
              lastName: UserMetadata.lastName,
              email: UserMetadata.email,
            })
            .from(UserMetadata)
            .where(inArray(UserMetadata.userId, ids))
        : [];
      const byId = new Map(meta.map((m) => [m.userId, m]));
      staff = members.map((m) => {
        const row = byId.get(m.userId);
        const name = [row?.firstName, row?.lastName].filter(Boolean).join(' ').trim() || null;
        return { userId: m.userId, role: m.role, name, email: row?.email ?? null };
      });
    } catch (error) {
      if (!(error instanceof ClerkOrgError)) staffError = 'Staff could not load.';
      else if (error.code === 'CLERK_ORGS_NOT_ENABLED') {
        staffError = 'Organizations are switched off in Clerk, so staff could not load.';
      } else staffError = 'Clerk is unavailable, so staff could not load.';
    }

    return c.json({
      success: true,
      church: {
        ...church,
        health,
        attention,
        lastNoteAt: notes[0]?.createdAt ?? null,
        needsYou: needsYouReasons(attention, notes[0]?.createdAt ?? null, now),
      },
      sponsorship: churchSponsorship(church, now),
      billingReady: churchPlans().length > 0,
      joinUrl: joinLink ? churchJoinUrl(getPublicAppOrigin(c), joinLink.token) : null,
      channels: channels.filter((s) => s.type === 'public'),
      groups: channels.filter((s) => s.type !== 'public').length,
      staff,
      staffError,
      notes,
      invoices,
      applications: approvedRows,
    });
  } catch (error: any) {
    const standardError = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]', action: 'get_church' });
    return c.json({ error: standardError.message, code: standardError.code }, 500);
  }
});

function recordsNotReady(c: any, error: unknown) {
  if (error instanceof RecordsNotReadyError) return c.json({ error: error.message, code: error.code }, 503);
  return null;
}

async function churchExists(churchId: string): Promise<boolean> {
  return Boolean(first(await db.select({ id: Churches.id }).from(Churches).where(eq(Churches.id, churchId)).limit(1)));
}

app.post('/api/admin/churches/:churchId/notes', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const churchId = c.req.param('churchId');
    const body = await c.req.json().catch(() => ({} as any));
    const input = cleanNoteInput(body.body);
    if (!input.ok) return c.json({ error: input.error, code: 'BAD_REQUEST' }, 400);
    if (!(await churchExists(churchId))) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    const userId = getAuth(c)?.userId ?? getHarvousSystemUserId();
    const note = await addChurchNote({ churchId, body: input.body, userId });
    return c.json({ success: true, note });
  } catch (error) {
    const resp = recordsNotReady(c, error);
    if (resp) return resp;
    const e = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/notes', action: 'add_church_note' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/admin/churches/:churchId/invoices', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const churchId = c.req.param('churchId');
    const body = await c.req.json().catch(() => ({} as any));
    const input = cleanInvoiceInput(body);
    if (!input.ok) return c.json({ error: input.error, code: 'BAD_REQUEST' }, 400);
    if (!(await churchExists(churchId))) return c.json({ error: 'Church not found', code: 'CHURCH_NOT_FOUND' }, 404);
    const userId = getAuth(c)?.userId ?? getHarvousSystemUserId();
    const invoice = await addChurchInvoice({ churchId, userId, value: input.value });
    return c.json({ success: true, invoice });
  } catch (error) {
    const resp = recordsNotReady(c, error);
    if (resp) return resp;
    const e = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/invoices', action: 'add_church_invoice' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/admin/churches/:churchId/invoices/:invoiceId/paid', async (c) => {
  const gate = await requireHarvousAdmin(c);
  if (gate) return gate;
  try {
    const body = await c.req.json().catch(() => ({} as any));
    const paidAt = body.paid === false ? null : new Date();
    const invoice = await setChurchInvoicePaid({
      churchId: c.req.param('churchId'),
      invoiceId: c.req.param('invoiceId'),
      paidAt,
    });
    if (!invoice) return c.json({ error: 'Invoice not found', code: 'INVOICE_NOT_FOUND' }, 404);
    return c.json({ success: true, invoice });
  } catch (error) {
    const resp = recordsNotReady(c, error);
    if (resp) return resp;
    const e = handleAPIError(error, { endpoint: '/api/admin/churches/[churchId]/invoices/[id]/paid', action: 'set_invoice_paid' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

export default app;
