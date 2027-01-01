/**
 * The locked door in front of the private Harvous 4 test site (docs/TEST_SITE.md).
 *
 * Cloudflare Access asks for an email and sends it a code before anything loads, and signs who it
 * let in onto every request. Both the Worker and the API check that signature for themselves,
 * because each also has an address (workers.dev, fly.dev) that Access doesn't stand in front of.
 *
 * Anything missing or wrong means the door stays shut.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export const DOOR_HEADER = 'cf-access-jwt-assertion';

export interface DoorSettings {
  /** `something.cloudflareaccess.com` */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag. */
  ACCESS_AUD?: string;
}

const keySets = new Map<string, JWTVerifyGetKey>();

function keysFor(issuer: string): JWTVerifyGetKey {
  let keys = keySets.get(issuer);
  if (!keys) keySets.set(issuer, (keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))));
  return keys;
}

/** The email Access let in, or null. `keys` is for tests. */
export async function whoCameIn(headers: Headers, settings: DoorSettings, keys?: JWTVerifyGetKey): Promise<string | null> {
  const team = settings.ACCESS_TEAM_DOMAIN?.trim();
  const audience = settings.ACCESS_AUD?.trim();
  const token = headers.get(DOOR_HEADER);
  if (!team || !audience || !token) return null;
  const issuer = `https://${team}`;
  try {
    const { payload } = await jwtVerify(token, keys ?? keysFor(issuer), { issuer, audience, algorithms: ['RS256'] });
    return typeof payload.email === 'string' && payload.email ? payload.email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}
