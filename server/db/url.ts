/**
 * Which database the API uses while it moves from Supabase to PlanetScale (docs/POSTGRES_EXIT.md).
 *
 * `HARVOUS_DATABASE=planetscale` is the switch. It is separate from the connection strings so that
 * moving over, or back, never involves handling a password: both strings stay in Fly throughout.
 *
 * No imports, so scripts/database-move/driver.mjs can load this file on its own.
 */

type Env = Record<string, string | undefined>;

export function databaseProvider(env: Env = process.env): 'planetscale' | 'supabase' {
  return env.HARVOUS_DATABASE === 'planetscale' ? 'planetscale' : 'supabase';
}

export function databaseUrl(env: Env = process.env): string | undefined {
  if (databaseProvider(env) === 'supabase') return env.SUPABASE_DATABASE_URL ?? env.SUPABASE_DIRECT_URL;
  // Never fall back to Supabase here: after the move that would write to the old copy.
  if (!env.PLANETSCALE_DATABASE_URL) throw new Error('HARVOUS_DATABASE is planetscale but PLANETSCALE_DATABASE_URL is not set');
  return planetScaleRuntimeUrl(env.PLANETSCALE_DATABASE_URL);
}

/** PlanetScale's own connection URI, adjusted for postgres.js and the API's pool. */
export function planetScaleRuntimeUrl(connectionUri: string): string {
  const url = new URL(connectionUri.trim());
  // A libpq-only setting. postgres.js would pass it to the server, which refuses the connection.
  // `sslmode=verify-full`, which stays, already checks the certificate against Node's own list.
  url.searchParams.delete('sslrootcert');
  url.searchParams.set('sslmode', 'verify-full');
  // The pooler. A deploy briefly runs two API machines, and the smallest server has few connections.
  url.port = '6432';
  return url.toString();
}
