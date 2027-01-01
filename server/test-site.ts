/**
 * The private Harvous 4 test site (docs/TEST_SITE.md): `HARVOUS_TEST_SITE=on`, set only in
 * fly.test-site.toml. Live Harvous never sets it, and then nothing here does anything.
 */
import type { Context, Next } from 'hono';
import { classifyDbTarget } from '@/utils/supabase-project-ref';
import { whoCameIn } from '../shared/test-site-door';

type Env = Record<string, string | undefined>;

export function isTestSite(env: Env = process.env): boolean {
  return env.HARVOUS_TEST_SITE?.trim() === 'on';
}

/** Settings that reach live people, live records or live money. None may be on the test site. */
const LIVE_ONLY = [
  'CLERK_SECRET_KEY',
  'CLERK_WEBHOOK_SECRET',
  'AUDIENCEFUL_API_KEY',
  'POLAR_WEBHOOK_SECRET',
  'POSTHOG_PERSONAL_API_KEY',
  'HARVOUS_SITE_INTAKE_SECRET',
  'HERESMYCHURCH_PARTNER_API_KEY',
  'KWS_API_KEY',
  'RESEND_API_KEY',
] as const;

/** Why this machine must not start as the test site, or an empty list. */
export function testSiteProblems(databaseUrl: string | undefined, env: Env = process.env): string[] {
  const problems: string[] = [];
  if (env.FLY_APP_NAME === 'harvous') problems.push('this is the live Fly app');
  // "Couldn't tell" counts as live.
  if (classifyDbTarget(databaseUrl).kind !== 'other') problems.push('the database is the live one, or can’t be recognized');
  for (const name of LIVE_ONLY) if (env[name]?.trim()) problems.push(`${name} belongs to live Harvous`);
  if (/^(production|live)$/i.test(env.POLAR_ENV?.trim() ?? '')) problems.push('POLAR_ENV takes real money');
  for (const name of ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'BETTER_AUTH_SECRET']) {
    if (!env[name]?.trim()) problems.push(`${name} is missing`);
  }
  return problems;
}

/** People who have come through the door since this machine started. */
const cameIn = new Set<string>();

/** On the test site, only those people can be emailed, apart from codes someone asks for themselves. */
export const canEmailFromTestSite = (address: string) => cameIn.has(address.trim().toLowerCase());

/** Test hook. */
export const __emptyTheRoom = () => cameIn.clear();

/** Everything but the health check needs the signature Cloudflare Access puts on a request. */
export function testSiteDoor(check: typeof whoCameIn = whoCameIn) {
  return async (c: Context, next: Next) => {
    if (!isTestSite() || c.req.path === '/api/health') return next();
    const email = await check(c.req.raw.headers, process.env);
    if (!email) return c.json({ error: 'This is a private test site', code: 'TEST_SITE_CLOSED' }, 403);
    cameIn.add(email);
    return next();
  };
}
