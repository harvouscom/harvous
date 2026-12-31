import { describe, expect, it, vi } from 'vitest';
import { buildChurchStaffInviteEmail, churchStaffInviteUrl, sendChurchStaffInviteEmail } from '../church-staff-invite-email';

const env = { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_EMAIL_API_TOKEN: 'tok' } as unknown as NodeJS.ProcessEnv;
const input = { to: 'sam@example.com', token: 'T0k-en_', churchName: 'Grace', inviterFirstName: 'Ana' };

describe('church staff invite email', () => {
  it('names the church and who asked, and links to the invite page', () => {
    const url = churchStaffInviteUrl('T0k-en_', { PUBLIC_APP_ORIGIN: 'https://app.test/' } as unknown as NodeJS.ProcessEnv);
    expect(url).toBe('https://app.test/churches/team/T0k-en_');
    const mail = buildChurchStaffInviteEmail({ churchName: 'Grace', inviterFirstName: 'Ana', url });
    expect(mail.subject).toBe('Join the Grace team on Harvous');
    expect(mail.text).toContain('Ana invited you');
    expect(mail.text).toContain(url);
    expect(mail.html).toContain(`href="${url}"`);
  });

  it('keeps typed names out of the markup and the subject on one line', () => {
    const mail = buildChurchStaffInviteEmail({ churchName: 'Grace\r\nBcc: x <b>', inviterFirstName: '<img src=x>', url: 'https://a.b/c' });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toContain('<b>');
  });

  it('reports failure instead of throwing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = vi.fn(async () => { throw new Error('offline'); });
    expect(await sendChurchStaffInviteEmail(input, env, down as unknown as typeof fetch)).toBe(false);
    const unset = vi.fn();
    expect(await sendChurchStaffInviteEmail(input, {} as NodeJS.ProcessEnv, unset as unknown as typeof fetch)).toBe(false);
    expect(unset).not.toHaveBeenCalled();
  });
});
