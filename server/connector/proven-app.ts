/**
 * Which known app a connected client really is, for showing that app's own icon in Settings.
 *
 * Apps name themselves, so a name proves nothing. What can't be borrowed is where the sign-in returns
 * to (or, for an app that is known by a web address, that address). A client counts as Claude only
 * when every place it may return to is Claude's.
 */
import { createClerkClient } from '@clerk/backend';
import { inArray } from 'drizzle-orm';
import { AuthConnectClients, db } from '../db';
import { isOwnConnectorSignIn } from '../auth/config';
import { connectorAppFromAddress, type ConnectorAppSlug } from '@/utils/connector-app-name';

const PAGE = 500;
const MAX_PAGES = 4;
const ASK_AGAIN_MS = 10 * 60_000;
/** Settings never waits longer than this for Clerk; the icon is there on the next visit. */
const WAIT_MS = 1_500;

const fromClerk = new Map<string, ConnectorAppSlug | null>();
let askedAt = Number.NEGATIVE_INFINITY;
let asking: Promise<void> | null = null;

export function appFromAddresses(addresses: readonly string[]): ConnectorAppSlug | null {
  const slugs = new Set(addresses.map((address) => connectorAppFromAddress(address)?.slug ?? null));
  return slugs.size === 1 ? [...slugs][0] : null;
}

async function askClerk(missing: readonly string[]): Promise<void> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return;
  const clerk = createClerkClient({ secretKey });
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await clerk.oauthApplications.list({ orderBy: '-created_at', limit: PAGE, offset: page * PAGE });
    for (const app of data) fromClerk.set(app.clientId, appFromAddresses(app.redirectUris));
    if (data.length < PAGE || missing.every((id) => fromClerk.has(id))) return;
  }
}

/** Known apps among these clients, by client id. One we can't prove is left out; it never throws. */
export async function provenApps(clientIds: readonly string[], now = Date.now()): Promise<Map<string, ConnectorAppSlug>> {
  const proven = new Map<string, ConnectorAppSlug>();
  let left: string[] = [];
  for (const id of clientIds) {
    if (id.startsWith('token:')) continue;
    const slug = id.startsWith('https://') ? appFromAddresses([id]) : null;
    if (slug) proven.set(id, slug);
    else left.push(id);
  }
  try {
    if (left.length && isOwnConnectorSignIn()) {
      const rows = await db
        .select({ clientId: AuthConnectClients.clientId, redirectUris: AuthConnectClients.redirectUris })
        .from(AuthConnectClients)
        .where(inArray(AuthConnectClients.clientId, left));
      for (const row of rows) {
        const slug = appFromAddresses(row.redirectUris);
        if (slug) proven.set(row.clientId, slug);
      }
      const found = new Set(rows.map((row) => row.clientId));
      left = left.filter((id) => !found.has(id));
    }
    const missing = left.filter((id) => !fromClerk.has(id));
    if (missing.length && !asking && now - askedAt >= ASK_AGAIN_MS) {
      askedAt = now;
      asking = askClerk(missing)
        .catch((error) => console.warn('[connector] could not ask Clerk which apps are connected:', (error as Error).message))
        .finally(() => {
          asking = null;
        });
    }
    if (missing.length && asking) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([asking, new Promise<void>((done) => (timer = setTimeout(done, WAIT_MS)))]);
      clearTimeout(timer);
    }
  } catch (error) {
    console.warn('[connector] could not tell which apps are connected:', (error as Error).message);
  }
  for (const id of left) {
    const slug = fromClerk.get(id);
    if (slug) proven.set(id, slug);
  }
  return proven;
}

export function __resetProvenApps() {
  fromClerk.clear();
  askedAt = Number.NEGATIVE_INFINITY;
  asking = null;
}
