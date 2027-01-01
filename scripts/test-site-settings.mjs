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

async function tokenId(token, accountId, fetchImpl) {
  for (const owner of ['user', `accounts/${accountId}`]) {
    const response = await fetchImpl(`https://api.cloudflare.com/client/v4/${owner}/tokens/verify`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => null);
    if (body?.success && body.result?.status === 'active') return body.result.id;
  }
  throw new Error('Cloudflare does not recognize TEST_SITE_R2_TOKEN');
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
  return {
    PLANETSCALE_DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: madeFrom(databaseUrl, 'sign-in'),
    BACKUP_CRON_SECRET: madeFrom(databaseUrl, 'maintenance'),
    ACCESS_TEAM_DOMAIN: need('ACCESS_TEAM_DOMAIN'),
    ACCESS_AUD: need('ACCESS_AUD'),
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_EMAIL_API_TOKEN: need('TEST_SITE_EMAIL_TOKEN'),
    R2_ACCOUNT_ID: accountId,
    ...r2Keys(r2Token, await tokenId(r2Token, accountId, fetchImpl)),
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
