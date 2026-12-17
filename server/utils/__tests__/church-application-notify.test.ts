import { describe, expect, it, vi } from 'vitest';
import {
  buildChurchRequestEmail,
  buildChurchRequestSlackText,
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
  vi.fn(async (url: string) =>
    String(url).includes('cloudflare')
      ? new Response(JSON.stringify({ success: true, result: { message_id: '<m>' } }), { status: 200 })
      : new Response('ok', { status: 200 }),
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

describe('church request Slack text', () => {
  it('neutralises Slack markup and links to admin', () => {
    const text = buildChurchRequestSlackText({ ...notice, churchName: '<!channel> Grace' });
    expect(text).not.toContain('<!channel>');
    expect(text).toContain('<https://app.harvous.com/admin/churches|Review in admin>');
  });
});

describe('notifyChurchRequest', () => {
  it('sends nothing without settings', async () => {
    const fetchImpl = ok();
    expect(isChurchRequestNotifyConfigured({})).toBe(false);
    expect(await notifyChurchRequest(notice, {}, fetchImpl)).toEqual({ email: false, slack: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('emails Derek with reply-to the applicant, and posts to Slack', async () => {
    const fetchImpl = ok();
    const env = {
      CLOUDFLARE_ACCOUNT_ID: 'acct',
      CLOUDFLARE_EMAIL_API_TOKEN: 'tok',
      SUPPORT_SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/x',
    };
    expect(isChurchRequestNotifyConfigured(env)).toBe(true);
    expect(await notifyChurchRequest(notice, env, fetchImpl)).toEqual({ email: true, slack: true });
    const calls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const mail = calls.find(([url]) => String(url).includes('cloudflare'))!;
    expect(JSON.parse(mail[1].body)).toMatchObject({ to: 'derek@harvous.com', reply_to: 'sam@example.com' });
    expect(calls.some(([url]) => url === 'https://hooks.slack.com/services/x')).toBe(true);
  });

  it('prefers the church webhook and recipient when set', async () => {
    const fetchImpl = ok();
    await notifyChurchRequest(notice, {
      CHURCH_REQUEST_SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/church',
      SUPPORT_SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/support',
    }, fetchImpl);
    const calls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.map(([url]) => url)).toEqual(['https://hooks.slack.com/services/church']);
  });

  it('never throws when a channel fails', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(notifyChurchRequest(notice, { SUPPORT_SLACK_WEBHOOK_URL: 'https://h' }, fetchImpl)).resolves.toEqual({ email: false, slack: false });
    errors.mockRestore();
  });
});
