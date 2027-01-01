import { describe, expect, it, vi } from 'vitest';
import {
  buildChurchRequestEmail,
  isChurchRequestNotifyConfigured,
  notifyChurchRequest,
  type ChurchRequestNotice,
} from '../church-application-notify';

const notice: ChurchRequestNotice = {
  source: 'site',
  churchName: 'Grace <b>Chapel</b>\nBcc: x@y.z',
  city: 'Tulsa',
  state: 'OK',
  country: 'US',
  applicantName: 'Sam Lee',
  applicantRole: 'Pastor',
  contactEmail: 'sam@example.com',
  hmcChurchId: 'hmc_1',
  notes: 'Interested in: Shared spaces',
};

const ok = () =>
  vi.fn(async () =>
    new Response(JSON.stringify({ success: true, result: { message_id: '<m>' } }), { status: 200 }),
  ) as unknown as typeof fetch;

describe('church request email', () => {
  it('escapes what a visitor typed and keeps the subject on one line', () => {
    const { subject, html, text } = buildChurchRequestEmail(notice);
    expect(subject).not.toMatch(/\n/);
    expect(subject.startsWith('Church request: Grace')).toBe(true);
    expect(html).not.toContain('<b>Chapel</b>');
    expect(html).toContain('&lt;b&gt;');
    expect(text).toContain('Email: sam@example.com');
    expect(text).toContain('https://app.harvous.com/admin/churches');
  });

  it('says when another person from a waiting church asked', () => {
    expect(buildChurchRequestEmail({ ...notice, sameChurchWaiting: true }).text).toMatch(/already has a request waiting/);
  });
});

describe('notifyChurchRequest', () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_EMAIL_API_TOKEN: 'tok' };
  const sentBody = (fetchImpl: typeof fetch) =>
    JSON.parse((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body);

  it('sends nothing without settings', async () => {
    const fetchImpl = ok();
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(isChurchRequestNotifyConfigured({})).toBe(false);
    expect(await notifyChurchRequest(notice, {}, fetchImpl)).toEqual({ email: false });
    expect(fetchImpl).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('emails Derek with reply-to the applicant, marked so HQ does not post it twice', async () => {
    const fetchImpl = ok();
    expect(isChurchRequestNotifyConfigured(env)).toBe(true);
    expect(await notifyChurchRequest(notice, env, fetchImpl)).toEqual({ email: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sentBody(fetchImpl)).toMatchObject({
      to: 'derek@harvous.com', reply_to: 'sam@example.com', headers: { 'X-Harvous-HQ': '1' },
    });
  });

  it('lets HQ show a second person from a waiting church, which it has no request for', async () => {
    const fetchImpl = ok();
    await notifyChurchRequest({ ...notice, sameChurchWaiting: true }, env, fetchImpl);
    expect(sentBody(fetchImpl)).not.toHaveProperty('headers');
  });

  it('uses the recipient from settings', async () => {
    const fetchImpl = ok();
    await notifyChurchRequest(notice, { ...env, CHURCH_REQUEST_NOTIFY_EMAIL: 'team@example.com' }, fetchImpl);
    expect(sentBody(fetchImpl).to).toBe('team@example.com');
  });

  it('never throws when the send fails', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(notifyChurchRequest(notice, env, fetchImpl)).resolves.toEqual({ email: false });
    errors.mockRestore();
  });
});
