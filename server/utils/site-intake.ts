import { timingSafeEqual } from 'node:crypto';

/**
 * Whether a request came from the harvous.com Worker: a shared secret (`HARVOUS_SITE_INTAKE_SECRET`,
 * the same value set there as HARVOUS_INTAKE_SECRET), compared in constant time. Callers answer 503
 * when it is unset, so a misconfigured deploy is loud on the site's side instead of silently
 * accepting anyone.
 */
export function intakeSecretMatches(provided: string | undefined): boolean {
  const expected = process.env.HARVOUS_SITE_INTAKE_SECRET?.trim();
  const given = provided?.split(',')[0]?.trim();
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
