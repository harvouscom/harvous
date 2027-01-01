/** Emails Harvous sends by itself come from Harvous, never from Derek's own address. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendCodeEmail, type CodePurpose } from '../sign-in-email';
import { sendChurchStaffInviteEmail } from '../../utils/church-staff-invite-email';

const sent = vi.fn();
const answer = async (_url: unknown, init?: RequestInit) => {
  sent(JSON.parse(String(init?.body)));
  return new Response(JSON.stringify({ success: true, result: { message_id: '<m>' } }));
};

beforeEach(() => {
  sent.mockClear();
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'a');
  vi.stubEnv('CLOUDFLARE_EMAIL_API_TOKEN', 't');
  vi.stubGlobal('fetch', answer);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const fromHarvous = { from: { address: 'accounts@harvous.com', name: 'Harvous' }, reply_to: 'derek@harvous.com' };

describe('who account emails come from', () => {
  it.each<CodePurpose>(['sign-in', 'email-verification', 'forget-password', 'change-email', 'confirm'])('a %s code', async (purpose) => {
    await sendCodeEmail({ to: 'p@example.com', code: '123456', purpose, minutes: 10, appOrigin: 'https://app.harvous.com' });
    expect(sent).toHaveBeenCalledWith(expect.objectContaining(fromHarvous));
  });

  it('a church team invite', async () => {
    expect(await sendChurchStaffInviteEmail({ to: 'p@example.com', token: 'x', churchName: 'New Hope', inviterFirstName: null })).toBe(true);
    expect(sent).toHaveBeenCalledWith(expect.objectContaining(fromHarvous));
  });
});
