import { Hono } from 'hono';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOOR_HEADER, whoCameIn } from '../../shared/test-site-door';
import { sendCloudflareEmail } from '../family/cloudflare-email';
import { __emptyTheRoom, testSiteDoor, testSiteProblems } from '../test-site';
import { r2BucketName } from '../utils/object-storage';

const TEAM = 'team.cloudflareaccess.com';
const DOOR = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: 'the-site' };
let ours: CryptoKeyPair;
let strangers: CryptoKeyPair;
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  ours = (await generateKeyPair('RS256')) as CryptoKeyPair;
  strangers = (await generateKeyPair('RS256')) as CryptoKeyPair;
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(ours.publicKey)), alg: 'RS256' }] });
});
beforeEach(() => {
  vi.stubEnv('HARVOUS_TEST_SITE', 'on');
  __emptyTheRoom();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function pass({ key = ours, aud = 'the-site', iss = `https://${TEAM}`, exp = '1h' } = {}) {
  const token = await new SignJWT({ email: 'Tester@Example.com' }).setProtectedHeader({ alg: 'RS256' }).setIssuer(iss).setAudience(aud).setExpirationTime(exp).sign(key.privateKey);
  return new Headers({ [DOOR_HEADER]: token });
}

describe('the door', () => {
  it('opens for someone Access let in', async () => {
    expect(await whoCameIn(await pass(), DOOR, keys)).toBe('tester@example.com');
  });

  it('stays shut for everything else', async () => {
    const shut = [
      await whoCameIn(new Headers(), DOOR, keys),
      await whoCameIn(new Headers({ [DOOR_HEADER]: 'nonsense' }), DOOR, keys),
      await whoCameIn(await pass({ key: strangers }), DOOR, keys),
      await whoCameIn(await pass({ aud: 'another-site' }), DOOR, keys),
      await whoCameIn(await pass({ iss: 'https://other.cloudflareaccess.com' }), DOOR, keys),
      await whoCameIn(await pass({ exp: '-1h' }), DOOR, keys),
      await whoCameIn(await pass(), {}, keys),
    ];
    expect(shut).toEqual(shut.map(() => null));
  });
});

describe('the API', () => {
  const app = () => {
    const hono = new Hono();
    hono.use('*', testSiteDoor((headers) => whoCameIn(headers, DOOR, keys)));
    hono.all('*', (c) => c.text('in'));
    return hono;
  };

  it('refuses every path but the health check', async () => {
    for (const path of ['/api/notes', '/mcp', '/']) expect((await app().request(path)).status).toBe(403);
    expect((await app().request('/api/health')).status).toBe(200);
    expect((await app().request('/api/notes', { headers: await pass() })).status).toBe(200);
  });

  it('does nothing on live Harvous', async () => {
    vi.stubEnv('HARVOUS_TEST_SITE', '');
    expect((await app().request('/api/notes')).status).toBe(200);
  });

  it('emails nobody but people who came in, and codes they ask for', async () => {
    const send = vi.fn(async () => Response.json({ success: true, result: { message_id: '1' } }));
    const mail = (to: string, askedFor?: boolean) =>
      sendCloudflareEmail({ accountId: 'a', apiToken: 'b' }, { to, subject: '', html: '', text: '', askedFor }, send as unknown as typeof fetch);
    expect((await mail('tester@example.com')).ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
    await app().request('/api/notes', { headers: await pass() });
    expect((await mail('Tester@example.com')).ok).toBe(true);
    expect((await mail('member@example.com')).ok).toBe(false);
    expect((await mail('other@example.com', true)).ok).toBe(true);
    vi.stubEnv('HARVOUS_TEST_SITE', '');
    expect((await mail('member@example.com')).ok).toBe(true);
  });

  it('keeps its own files', () => {
    expect(r2BucketName('library-files')).toBe('harvous-test-library-files');
    vi.stubEnv('HARVOUS_TEST_SITE', '');
    expect(r2BucketName('library-files')).toBe('harvous-library-files');
  });
});

describe('starting', () => {
  const good = { ...DOOR, BETTER_AUTH_SECRET: 's', FLY_APP_NAME: 'harvous-test-site' };
  const db = (branch: string) => `postgresql://role.${branch}:pw@aws-us-east-1.pg.psdb.cloud:5432/postgres`;

  it('is allowed with its own database and no live settings', () => {
    expect(testSiteProblems(db('abcdefghijkl'), good)).toEqual([]);
  });

  it('is refused near anything live', () => {
    expect(testSiteProblems(db('9lymnuxjbiv0'), good)).toHaveLength(1);
    expect(testSiteProblems(undefined, good)).toHaveLength(1);
    expect(testSiteProblems(db('abcdefghijkl'), { ...good, FLY_APP_NAME: 'harvous', CLERK_SECRET_KEY: 'x', POLAR_ENV: 'production' })).toHaveLength(3);
    expect(testSiteProblems(db('abcdefghijkl'), {})).toHaveLength(3);
  });
});
