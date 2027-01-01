import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain module, run by the workflow
import { testSiteSettings } from '../test-site-settings.mjs';

const env = {
  TEST_SITE_DATABASE_URL: 'postgresql://u:p@example.test/db',
  CLOUDFLARE_ACCOUNT_ID: 'acct',
  TEST_SITE_R2_TOKEN: 'r2-token',
  TEST_SITE_EMAIL_TOKEN: 'email-token',
  ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
  ACCESS_AUD: 'aud',
};
const answers = (where: string) =>
  vi.fn(async (url: string) => Response.json(url.includes(where) ? { success: true, result: { id: 'tok', status: 'active' } } : { success: false }));

describe('test site settings', () => {
  it('makes the R2 keys from the token, whoever owns it', async () => {
    for (const where of ['/user/', '/accounts/acct/']) {
      const settings = await testSiteSettings(env, answers(where));
      expect(settings.R2_ACCESS_KEY_ID).toBe('tok');
      expect(settings.R2_SECRET_ACCESS_KEY).toBe(createHash('sha256').update('r2-token').digest('hex'));
    }
  });

  it('makes two different secrets, the same each time', async () => {
    const one = await testSiteSettings(env, answers('/user/'));
    const two = await testSiteSettings(env, answers('/user/'));
    expect(one).toEqual(two);
    expect(one.BETTER_AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
    expect(one.BETTER_AUTH_SECRET).not.toBe(one.BACKUP_CRON_SECRET);
  });

  it('stops at a missing key, a pasted line break or a token Cloudflare refuses', async () => {
    await expect(testSiteSettings({ ...env, TEST_SITE_EMAIL_TOKEN: '' }, answers('/user/'))).rejects.toThrow('TEST_SITE_EMAIL_TOKEN');
    await expect(testSiteSettings({ ...env, ACCESS_AUD: 'a\nB=c' }, answers('/user/'))).rejects.toThrow('not one line');
    await expect(testSiteSettings(env, answers('nowhere'))).rejects.toThrow(/TEST_SITE_R2_TOKEN.*TEST_SITE_EMAIL_TOKEN/);
  });

  it('says which wrong thing was pasted, never the thing', async () => {
    const pasted = 'ab'.repeat(32);
    const error = await testSiteSettings({ ...env, TEST_SITE_R2_TOKEN: pasted }, answers('nowhere')).catch((e: Error) => e.message);
    expect(error).toContain('Secret Access Key');
    expect(error).not.toContain(pasted);
  });
});
