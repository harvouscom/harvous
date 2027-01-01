/**
 * Which database the API uses (docs/POSTGRES_EXIT.md).
 *
 * `HARVOUS_DATABASE=planetscale`, set on Fly, is the live one. Without it, `SUPABASE_DATABASE_URL`
 * names whatever Postgres you develop or test against; the name is left over from Supabase, which
 * was closed on 2026-12-31.
 */

type Env = Record<string, string | undefined>;

export function databaseProvider(env: Env = process.env): 'planetscale' | 'supabase' {
  return env.HARVOUS_DATABASE === 'planetscale' ? 'planetscale' : 'supabase';
}

export function databaseUrl(env: Env = process.env): string | undefined {
  if (databaseProvider(env) === 'supabase') return env.SUPABASE_DATABASE_URL ?? env.SUPABASE_DIRECT_URL;
  // Never fall back here: production would quietly use some other database.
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
