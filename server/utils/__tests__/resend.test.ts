/** What Resend is given, and reading its lists to the end. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ensureProperties, everybodyStopped, importCsv } from '../resend';

beforeEach(() => void vi.stubEnv('RESEND_API_KEY', 're_x'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('quotes every cell, so a name can’t add a person or a column', () => {
  expect(importCsv(['fill_1'], [{ email: 'a@b.co', values: ['O"Neil, Ana\nx@y.co'] }])).toBe('"email","fill_1"\r\n"a@b.co","O""Neil, Ana\nx@y.co"');
});

it('adds only the blanks Resend doesn’t have yet', async () => {
  const fetch = vi.fn(async () => Response.json({ data: [{ key: 'fill_1' }] }));
  vi.stubGlobal('fetch', fetch);
  await ensureProperties(['fill_1', 'fill_2']);
  expect(fetch.mock.calls.slice(1).map((call) => (call as unknown as [string, { body: string }])[1].body)).toEqual(['{"key":"fill_2","type":"string"}']);
});

it('reads every page of who stopped', async () => {
  const fetch = vi.fn(async (url: string) =>
    Response.json(url.includes('after=2') ? { data: [{ id: '3', email: 'c@b.co', unsubscribed: true }] } : { has_more: true, data: [{ id: '1', email: 'a@b.co', unsubscribed: true }, { id: '2', email: 'b@b.co', unsubscribed: false }] }),
  );
  vi.stubGlobal('fetch', fetch);
  expect(await everybodyStopped()).toEqual(['a@b.co', 'c@b.co']);
});
