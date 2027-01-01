/** What Resend is given, and only believing a webhook it signed. */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ensureProperties, importCsv, resendSigned } from '../resend';

const KEY = Buffer.from('a secret').toString('base64');
beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 're_x');
  vi.stubEnv('RESEND_WEBHOOK_SECRET', `whsec_${KEY}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('quotes every cell, so a name can’t add a person or a column', () => {
  expect(importCsv(['fill_1'], [{ email: 'a@b.co', values: ['O"Neil, Ana\nx@y.co'] }])).toBe('"email","fill_1"\r\n"a@b.co","O""Neil, Ana\nx@y.co"');
});

it('believes a webhook only when Resend signed it, just now', () => {
  const now = 1_800_000_000_000;
  const time = String(now / 1000);
  const sign = (body: string) => `v1,${createHmac('sha256', Buffer.from(KEY, 'base64')).update(`m1.${time}.${body}`).digest('base64')}`;
  const headers = (signature: string) => new Headers({ 'svix-id': 'm1', 'svix-timestamp': time, 'svix-signature': signature });
  expect(resendSigned(headers(`v1,b2xk ${sign('{}')}`), '{}', now)).toBe(true);
  expect(resendSigned(headers(sign('{}')), '{"a":1}', now)).toBe(false);
  expect(resendSigned(headers(sign('{}')), '{}', now + 600_000)).toBe(false);
  expect(resendSigned(new Headers(), '{}', now)).toBe(false);
  vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
  expect(resendSigned(headers(sign('{}')), '{}', now)).toBe(false);
});

it('adds only the blanks Resend doesn’t have yet', async () => {
  const fetch = vi.fn(async () => Response.json({ data: [{ key: 'fill_1' }] }));
  vi.stubGlobal('fetch', fetch);
  await ensureProperties(['fill_1', 'fill_2']);
  expect(fetch.mock.calls.slice(1).map((call) => (call as unknown as [string, { body: string }])[1].body)).toEqual(['{"key":"fill_2","type":"string"}']);
});
