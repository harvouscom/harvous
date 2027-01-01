/**
 * Prints the private test site's settings for `flyctl secrets import` (docs/TEST_SITE.md), so
 * setting it up takes four keys rather than a dozen. Never print this to a log: it is piped.
 *
 * The random ones are made from the test database's address, which is itself a secret: the same every
 * time, and changed by changing the database password (which signs the testers out).
 */
import { createHash, createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const madeFrom = (databaseUrl, name) =>
  createHmac('sha256', databaseUrl.trim()).update(`harvous-test-site:${name}`).digest('hex');

/** An R2 token's S3 key is the token's id, and its S3 secret is the SHA-256 of the token. */
export const r2Keys = (token, id) => ({
  R2_ACCESS_KEY_ID: id,
  R2_SECRET_ACCESS_KEY: createHash('sha256').update(token).digest('hex'),
});

/** Says which of the things on Cloudflare's page was pasted, without saying the thing. */
export function looksLike(token) {
  if (/^[0-9a-f]{32}$/.test(token)) return 'it looks like the Access Key ID, not the token value';
  if (/^[0-9a-f]{64}$/.test(token)) return 'it looks like the Secret Access Key, not the token value';
  if (/^https?:/.test(token)) return 'it looks like an address, not the token value';
  return /^[\w-]{40,80}$/.test(token) ? 'it has the shape of a token' : 'it does not have the shape of a token';
}

async function tokenId(name, token, accountId, fetchImpl) {
  const answers = [];
  for (const owner of ['user', `accounts/${accountId}`]) {
    const response = await fetchImpl(`https://api.cloudflare.com/client/v4/${owner}/tokens/verify`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => null);
    if (body?.success && body.result?.status === 'active') return body.result.id;
    answers.push(body?.errors?.[0]?.code ?? body?.result?.status ?? response.status);
  }
  throw new Error(`Cloudflare does not recognize ${name} (${answers.join(', ')}): ${looksLike(token)}`);
}

export async function testSiteSettings(env, fetchImpl = fetch) {
  const need = (name) => {
    const value = env[name]?.trim();
    if (!value || /\s/.test(value)) throw new Error(`${name} is ${value ? 'not one line' : 'missing'}`);
    return value;
  };
  const databaseUrl = need('TEST_SITE_DATABASE_URL');
  const accountId = need('CLOUDFLARE_ACCOUNT_ID');
  const r2Token = need('TEST_SITE_R2_TOKEN');
  const emailToken = need('TEST_SITE_EMAIL_TOKEN');
  // Both are checked before either is reported, so one run names every wrong key.
  const [r2, email] = await Promise.allSettled([
    tokenId('TEST_SITE_R2_TOKEN', r2Token, accountId, fetchImpl),
    tokenId('TEST_SITE_EMAIL_TOKEN', emailToken, accountId, fetchImpl),
  ]);
  const wrong = [r2, email].filter((check) => check.status === 'rejected').map((check) => check.reason.message);
  if (wrong.length) throw new Error(wrong.join('. '));
  return {
    PLANETSCALE_DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: madeFrom(databaseUrl, 'sign-in'),
    BACKUP_CRON_SECRET: madeFrom(databaseUrl, 'maintenance'),
    ACCESS_TEAM_DOMAIN: need('ACCESS_TEAM_DOMAIN'),
    ACCESS_AUD: need('ACCESS_AUD'),
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_EMAIL_API_TOKEN: emailToken,
    R2_ACCOUNT_ID: accountId,
    ...r2Keys(r2Token, r2.value),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    for (const [name, value] of Object.entries(await testSiteSettings(process.env))) console.log(`${name}=${value}`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
