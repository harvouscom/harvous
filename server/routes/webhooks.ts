/**
 * Webhooks routes — Hono port
 *
 * Endpoints:
 *   POST /api/webhooks/clerk
 *   POST /api/webhooks/polar
 */

import { Hono } from 'hono';
import { verifyWebhook } from '@clerk/backend/webhooks';
import { validateEvent, WebhookVerificationError } from '@polar-sh/sdk/webhooks';
import { tagAsAppUser } from '@/utils/audienceful';
import { handleAPIError } from '@/utils/error-handling';
import { invalidateUserCache } from '../utils/user-cache';
import { personJoinedOrChanged } from '../utils/email-contacts';
import { firstHeaderValue } from '../utils/polar-client';
import { deleteAccountData, deleteOwnSignIn } from '../utils/delete-account';
import {
  polarBillingIntent,
  productIdFromPolarData,
  externalUserIdFromPolarData,
  customerIdFromPolarData,
  subscriptionStatusFromPolarData,
  churchIdFromPolarData,
  discountIdFromPolarData,
} from '../utils/polar-webhook';
import {
  applyPolarSubscriptionEntitlement,
  setPolarCustomerId,
  getPolarCustomerId,
  markFoundingClaimed,
} from '../utils/entitlements';
import {
  applyChurchSubscription,
  findChurchBySubscriptionId,
} from '../utils/church-entitlement';
import { getActiveChurchByOrgId } from '../utils/church-staff';
import { syncChurchStaffForOrg } from '../utils/church-staff-sync';
import { acceptOwnInviteFromClerk, isOwnRoster } from '../utils/church-roster-store';
import { isOwnRosterEnabled } from '../utils/clerk-org';
import { planForProductId, isChurchProductId, foundingOffer } from '@/lib/billing-plans';
import { db, first, UserMetadata, eq } from '../db';

const app = new Hono();

// ─── Types ────────────────────────────────────────────────────────────

interface ClerkUserWebhookEvent {
  type: 'user.created' | 'user.updated' | 'user.deleted';
  data: {
    id: string;
    email_addresses: Array<{
      email_address: string;
      id: string;
      verification?: { status: string };
    }>;
    primary_email_address_id?: string;
    first_name?: string | null;
    last_name?: string | null;
    username?: string | null;
    created_at?: number;
    updated_at?: number;
    [key: string]: any;
  };
  object: 'event';
  timestamp?: number;
}

/**
 * Legacy Clerk event (older instances). Prefer user.created / user.updated —
 * current Clerk event catalogs no longer list emailAddress.created.
 */
interface ClerkEmailWebhookEvent {
  type: 'emailAddress.created';
  data: {
    id: string;
    email_address: string;
    user_id: string;
    verification?: { status: string };
    [key: string]: any;
  };
  object: 'event';
  timestamp?: number;
}

/**
 * Clerk organization membership change — the church staff roster moving.
 * Only `organization.id` is consumed; the roster itself is re-read from Clerk
 * so the reconcile never trusts a single event's view of the world.
 */
interface ClerkOrgMembershipWebhookEvent {
  type:
    | 'organizationMembership.created'
    | 'organizationMembership.updated'
    | 'organizationMembership.deleted';
  data: {
    organization?: { id?: string } | null;
    [key: string]: any;
  };
  object: 'event';
}

type ClerkWebhookEvent = ClerkUserWebhookEvent | ClerkEmailWebhookEvent;

// ─── Helpers ──────────────────────────────────────────────────────────

const SVIX_HEADER_NAMES = ['svix-id', 'svix-timestamp', 'svix-signature'] as const;

/**
 * Netlify's proxy can duplicate individual headers, which Fetch's Headers.get()
 * then joins with ", " (e.g. "msg_abc, msg_abc"). Same class of bug already
 * worked around for Authorization in middleware/auth.ts — here it corrupts the
 * exact string Clerk's webhook library hashes (id.timestamp.body), so every
 * signature check fails with "No matching signature found" even with the
 * correct secret. Rebuild the request with de-duplicated svix-* headers before
 * verifying. Safe to split on ", " (not bare ","): svix-signature's own format
 * uses "v1,<sig>" (no space) with a plain space between multiple signatures,
 * so a genuine header value never legitimately contains ", ".
 */
async function dedupeSvixHeaders(req: Request): Promise<Request> {
  const headers = new Headers(req.headers);
  let sawDuplicate = false;

  for (const name of SVIX_HEADER_NAMES) {
    const value = headers.get(name);
    if (value?.includes(', ')) {
      sawDuplicate = true;
      headers.set(name, value.split(', ')[0]);
    }
  }

  if (!sawDuplicate) return req;

  const body = await req.clone().arrayBuffer();
  return new Request(req.url, { method: req.method, headers, body });
}

function activityFromClerkUserData(data: ClerkUserWebhookEvent['data']) {
  return {
    signedUpAt: data.created_at ?? null,
    lastSignInAt: data.last_sign_in_at ?? null,
    lastActiveAt: data.last_active_at ?? data.updated_at ?? null,
  };
}

function getPrimaryAddress({ data }: ClerkUserWebhookEvent) {
  const addresses = data.email_addresses ?? [];
  return addresses.find((email) => email.id === data.primary_email_address_id) ?? addresses[0] ?? null;
}

function getPrimaryEmail(event: ClerkUserWebhookEvent): string | null {
  return getPrimaryAddress(event)?.email_address ?? null;
}

/**
 * Put a member on Harvous's own email list and on Audienceful's, while both are kept. Each is
 * tried whatever happens to the other; either failing asks Clerk to send the event again, and
 * both writes are safe to repeat.
 */
async function syncEmailLists(event: ClerkUserWebhookEvent, email: string) {
  const { id: userId, first_name, last_name } = event.data;
  const [own, audienceful] = await Promise.allSettled([
    personJoinedOrChanged({
      userId,
      email,
      firstName: first_name,
      lastName: last_name,
      emailVerified: getPrimaryAddress(event)?.verification?.status === 'verified',
    }),
    process.env.AUDIENCEFUL_API_KEY
      ? tagAsAppUser(email, userId, first_name || undefined, last_name || undefined, activityFromClerkUserData(event.data))
      : null,
  ]);
  if (own.status === 'rejected') throw own.reason;
  if (audienceful.status === 'rejected') throw audienceful.reason;
  return audienceful.value;
}

async function handleEmailCreated(event: ClerkEmailWebhookEvent): Promise<void> {
  console.log(`[Webhook] Processing ${event.type} event`);

  if (!event.data) throw new Error('Event data is missing');

  const email_address = event.data.email_address;
  const user_id = event.data.user_id;

  if (!email_address) {
    console.warn('[Webhook] Event missing email_address, skipping Audienceful sync');
    return;
  }
  if (!process.env.AUDIENCEFUL_API_KEY) return;
  if (!user_id) {
    console.error('[Webhook] Event missing user_id');
    throw new Error('Event missing user_id');
  }

  let firstName: string | undefined;
  let lastName: string | undefined;
  let activity:
    | {
        signedUpAt: number | null;
        lastSignInAt: number | null;
        lastActiveAt: number | null;
      }
    | undefined;

  try {
    const { createClerkClient } = await import('@clerk/backend');
    const clerkSecretKey = process.env.CLERK_SECRET_KEY;

    if (clerkSecretKey) {
      const clerkClient = createClerkClient({ secretKey: clerkSecretKey });
      const user = await clerkClient.users.getUser(user_id);
      firstName = user.firstName || undefined;
      lastName = user.lastName || undefined;
      activity = {
        signedUpAt: user.createdAt ?? null,
        lastSignInAt: user.lastSignInAt ?? null,
        lastActiveAt: user.lastActiveAt ?? user.updatedAt ?? null,
      };
    } else {
      console.warn('[Webhook] CLERK_SECRET_KEY not configured; syncing without name');
    }
  } catch (error: any) {
    console.warn('[Webhook] Failed to fetch user details from Clerk; syncing without name:', error.message);
  }

  try {
    const result = await tagAsAppUser(email_address, user_id, firstName, lastName, activity);
    console.log('[Webhook] Tagged user in Audienceful (emailAddress.created):', {
      email: email_address,
      clerkUserId: user_id,
      audiencefulId: result.id || result.uid,
    });
  } catch (error: any) {
    console.error('[Webhook] Failed to tag user in Audienceful (emailAddress.created):', error.message);
    handleAPIError(error, {
      endpoint: '/api/webhooks/clerk',
      action: 'tag_audienceful_user',
      userId: user_id,
      email: email_address,
    });
    throw error;
  }
}

async function handleUserCreated(event: ClerkUserWebhookEvent): Promise<void> {
  const { id: clerkUserId } = event.data;
  const email = getPrimaryEmail(event);

  console.log('[Webhook] Processing user.created event:', { clerkUserId, email: email || 'NO_EMAIL' });

  if (!email) {
    console.warn('[Webhook] User has no email address, skipping Audienceful sync');
    return;
  }

  try {
    const result = await syncEmailLists(event, email);
    console.log('[Webhook] Added user to the email lists:', { clerkUserId, audiencefulId: result?.id || result?.uid });
  } catch (error: any) {
    console.error('[Webhook] Failed to add user to the email lists:', error.message);
    handleAPIError(error, { endpoint: '/api/webhooks/clerk', action: 'tag_audienceful_user', userId: clerkUserId, email });
    throw error;
  }
}

async function handleUserUpdated(event: ClerkUserWebhookEvent): Promise<void> {
  const { id: clerkUserId } = event.data;
  const email = getPrimaryEmail(event);

  console.log('[Webhook] Processing user.updated event:', { clerkUserId, email: email || 'NO_EMAIL' });

  try {
    await invalidateUserCache(clerkUserId);
  } catch (cacheError: unknown) {
    const message = cacheError instanceof Error ? cacheError.message : String(cacheError);
    console.warn('[Webhook] Failed to invalidate user cache after user.updated:', { clerkUserId, message });
  }

  if (!email) {
    console.log('[Webhook] User has no email, skipping Audienceful update');
    return;
  }

  try {
    const result = await syncEmailLists(event, email);
    console.log('[Webhook] Updated user on the email lists:', { clerkUserId, audiencefulId: result?.id || result?.uid });
  } catch (error: any) {
    console.error('[Webhook] Failed to update user on the email lists:', error.message);
    handleAPIError(error, { endpoint: '/api/webhooks/clerk', action: 'update_audienceful_user', userId: clerkUserId, email });
    throw error;
  }
}

/**
 * A user deleted in Clerk — from its dashboard, or by our own delete-account route. Either way
 * the account's data goes with it, through the same routine the route uses, so deleting someone
 * in the dashboard cannot leave their notes, history and billing behind. Idempotent: when the
 * route already ran, this finds nothing left and does nothing.
 */
async function handleUserDeleted(event: ClerkUserWebhookEvent): Promise<void> {
  const userId = event.data.id;
  if (!userId) return;
  const { failures } = await deleteAccountData(userId);
  await deleteOwnSignIn(userId);
  console.log('User deleted in Clerk:', userId, failures.length ? `(failed: ${failures.join(', ')})` : '');
}

/**
 * Staff roster changed in Clerk — reconcile Harvous membership rows so a newly
 * accepted invite gets `leader` access without anyone pressing "Sync staff".
 *
 * Never throws: this handler shares the Clerk webhook endpoint with user sync,
 * and a church that isn't registered (or a Clerk hiccup) must not make Clerk
 * retry unrelated user events. The manual sync button remains the fallback.
 */
async function handleOrgMembershipChanged(event: ClerkOrgMembershipWebhookEvent): Promise<void> {
  const orgId = event.data?.organization?.id;
  if (!orgId) {
    console.warn('[Webhook] Org membership event with no organization id:', event.type);
    return;
  }

  try {
    const church = await getActiveChurchByOrgId(orgId);
    if (!church) {
      // Not every Clerk org is a Harvous church — nothing to reconcile.
      return;
    }
    if (isOwnRosterEnabled() && (await isOwnRoster(orgId))) {
      // Harvous holds this church's staff list, so Clerk's no longer counts. The one thing still
      // worth hearing: someone accepting an invite Clerk emailed before the list moved.
      const person = event.data?.public_user_data;
      if (event.type !== 'organizationMembership.created' || !person?.user_id || !person?.identifier) return;
      const accepted = await acceptOwnInviteFromClerk(orgId, person.user_id, person.identifier);
      console.log('[Webhook] Clerk invite accepted for a church that has moved:', { orgId, accepted });
      if (accepted === 'gone' || accepted === 'full') return;
    }
    const result = await syncChurchStaffForOrg(orgId);
    console.log('[Webhook] Church staff reconciled:', {
      orgId,
      type: event.type,
      ok: result.ok,
      ...(result.ok ? { staffCount: result.staffCount, spaces: result.spaces.length } : { code: result.code }),
    });
  } catch (error: any) {
    console.error('[Webhook] Church staff reconcile failed (manual sync still available):', {
      orgId,
      error: error?.message ?? error,
    });
  }
}

// ─── POST /api/webhooks/clerk ─────────────────────────────────────────

app.post('/api/webhooks/clerk', async (c) => {
  const startTime = Date.now();

  try {
    console.log('[Webhook] Webhook request received:', {
      method: c.req.method,
      url: c.req.url,
      headers: {
        'svix-id': c.req.header('svix-id') || 'MISSING',
        'svix-timestamp': c.req.header('svix-timestamp') || 'MISSING',
        'svix-signature': c.req.header('svix-signature') ? 'PRESENT' : 'MISSING',
      },
    });

    const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error('[Webhook] CLERK_WEBHOOK_SECRET not configured');
      return c.json({ error: 'Webhook secret not configured' }, 500);
    }

    // Verify the webhook signature (after stripping Netlify's occasional header duplication)
    let event: ClerkWebhookEvent;
    try {
      const cleanedRequest = await dedupeSvixHeaders(c.req.raw);
      event = (await verifyWebhook(cleanedRequest, { signingSecret: webhookSecret })) as ClerkWebhookEvent;
      console.log('[Webhook] Signature verification successful:', { eventType: event.type });
    } catch (error: any) {
      console.error('[Webhook] Signature verification failed:', error.message);
      return c.json({ error: 'Invalid webhook signature' }, 401);
    }

    // Org membership changes carry an organization, not a user — handle them
    // before the user-id extraction below, which would read an empty id.
    // Compared as a string: Clerk's SDK types only enumerate the user events
    // this endpoint was originally written for.
    const eventType: string = event.type;
    if (
      eventType === 'organizationMembership.created' ||
      eventType === 'organizationMembership.updated' ||
      eventType === 'organizationMembership.deleted'
    ) {
      await handleOrgMembershipChanged(event as unknown as ClerkOrgMembershipWebhookEvent);
      return c.json({ received: true });
    }

    // Extract userId for logging
    let userId: string;
    try {
      if (event.type === 'emailAddress.created') {
        userId = (event as ClerkEmailWebhookEvent).data.user_id || '';
      } else {
        userId = (event as ClerkUserWebhookEvent).data.id || '';
      }
    } catch (error: any) {
      console.error('[Webhook] Error extracting userId:', error.message);
      throw error;
    }

    console.log('[Webhook] Received event:', { type: event.type, userId });

    // Process the event. Email list failures return 5xx so Clerk retries.
    // Intentional skips (no email) still return 200.
    try {
      switch (event.type) {
        case 'emailAddress.created':
          await handleEmailCreated(event as ClerkEmailWebhookEvent);
          break;
        case 'user.created':
          await handleUserCreated(event as ClerkUserWebhookEvent);
          break;
        case 'user.updated':
          await handleUserUpdated(event as ClerkUserWebhookEvent);
          break;
        case 'user.deleted':
          await handleUserDeleted(event as ClerkUserWebhookEvent);
          break;
        default:
          console.log('[Webhook] Unhandled event type:', (event as any).type);
      }
    } catch (error: any) {
      console.error('[Webhook] Error processing event (returning 500 for Clerk retry):', {
        eventType: event.type,
        error: error.message,
      });

      let errorUserId: string;
      try {
        if (event.type === 'emailAddress.created') {
          errorUserId = (event as ClerkEmailWebhookEvent).data?.user_id || 'unknown';
        } else {
          errorUserId = (event as ClerkUserWebhookEvent).data?.id || 'unknown';
        }
      } catch (_extractError) {
        errorUserId = 'unknown';
      }

      handleAPIError(error, { endpoint: '/api/webhooks/clerk', action: `process_${event.type}`, userId: errorUserId });
      return c.json(
        { error: 'Email list sync failed', message: error?.message || 'Sync failed', eventType: event.type },
        500
      );
    }

    const duration = Date.now() - startTime;
    console.log('[Webhook] Complete:', { eventType: event.type, durationMs: duration });

    return c.json({ message: 'Webhook processed successfully', eventType: event.type });
  } catch (error: any) {
    const duration = Date.now() - startTime;
    console.error('[Webhook] Error in webhook processing:', { error: error.message, durationMs: duration });

    if (error.message?.includes('signature') || error.message?.includes('Unauthorized')) {
      return c.json({ error: error.message || 'Invalid webhook signature' }, 401);
    }

    return c.json({ error: 'Internal server error', message: error?.message || 'An unexpected error occurred' }, 500);
  }
});

// ─── POST /api/webhooks/polar ─────────────────────────────────────────

app.post('/api/webhooks/polar', async (c) => {
  try {
    const secret = process.env.POLAR_WEBHOOK_SECRET;
    if (!secret) {
      console.error('[Polar webhook] POLAR_WEBHOOK_SECRET not configured');
      return c.json({ error: 'Webhook secret not configured' }, 500);
    }

    const rawBody = await c.req.text();
    // Standard Webhooks headers; Netlify may duplicate as "v, v" — take the first.
    const headers: Record<string, string> = {
      'webhook-id': firstHeaderValue(c.req.header('webhook-id')) ?? '',
      'webhook-timestamp': firstHeaderValue(c.req.header('webhook-timestamp')) ?? '',
      'webhook-signature': firstHeaderValue(c.req.header('webhook-signature')) ?? '',
    };

    let event: { type: string; data: unknown };
    try {
      event = validateEvent(rawBody, headers, secret) as { type: string; data: unknown };
    } catch (error) {
      if (error instanceof WebhookVerificationError) {
        console.error('[Polar webhook] Signature verification failed');
        return c.json({ error: 'Invalid webhook signature' }, 401);
      }
      throw error;
    }

    const eventType = event.type;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = event.data as any;
    console.log('[Polar webhook] Received:', { eventType });

    const intent = polarBillingIntent(eventType, subscriptionStatusFromPolarData(data));
    if (!intent) {
      return c.json({ ok: true, skipped: true });
    }

    const eventProductId = productIdFromPolarData(data);
    const eventSubscriptionId = typeof data?.id === 'string' ? data.id : null;

    // ── Church branch ────────────────────────────────────────────────────
    // A church subscription grants the org, not the buyer. It must be handled
    // before the user path so a staff member's checkout never mints them a
    // personal entitlement (and so a cancel never revokes their own Plus).
    // Cancels can arrive without metadata, so fall back to the stored
    // subscription id.
    if (isChurchProductId(eventProductId) || churchIdFromPolarData(data)) {
      const churchId =
        churchIdFromPolarData(data) ??
        (eventSubscriptionId ? (await findChurchBySubscriptionId(eventSubscriptionId))?.id ?? null : null);

      if (!churchId) {
        console.warn('[Polar webhook] Church product with no resolvable church', {
          eventType,
          eventSubscriptionId,
        });
        return c.json({ ok: true, skipped: true });
      }

      const applied = await applyChurchSubscription({
        churchId,
        enabled: intent === 'enable',
        subscriptionId: eventSubscriptionId,
        status: subscriptionStatusFromPolarData(data),
      });
      if (!applied) {
        console.warn('[Polar webhook] Church not found for subscription', { churchId, eventType });
      }
      return c.json({ ok: true, church: churchId, enabled: intent === 'enable' });
    }

    const userId = externalUserIdFromPolarData(data);
    if (!userId) {
      console.warn('[Polar webhook] Could not resolve user id (no external_customer_id)', { eventType });
      return c.json({ ok: true, skipped: true });
    }

    // Opportunistically store the Polar customer id for fallback/audit.
    const customerId = customerIdFromPolarData(data);
    if (customerId) {
      const existing = await getPolarCustomerId(userId);
      if (!existing) await setPolarCustomerId(userId, customerId);
    }

    const productId = eventProductId;
    const subscriptionId = eventSubscriptionId;

    if (intent === 'enable') {
      if (productId && planForProductId(productId)) {
        await applyPolarSubscriptionEntitlement({ userId, productId, subscriptionId, enabled: true });
      }
      // Founding rides the standard annual product with a `duration: once`
      // discount, so this event is the only place the claim is visible. Stamped
      // once and never cleared — see UserMetadata.foundingClaimedAt.
      const offer = foundingOffer();
      if (offer && discountIdFromPolarData(data) === offer.discountId) {
        await markFoundingClaimed(userId);
      }
    } else {
      // disable — clear this product's rows, or all billing rows if no product on the event.
      await applyPolarSubscriptionEntitlement({ userId, productId, subscriptionId, enabled: false });
    }

    return c.json({ ok: true });
  } catch (error: any) {
    console.error('[Polar webhook] Error:', error?.message || error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

export default app;
