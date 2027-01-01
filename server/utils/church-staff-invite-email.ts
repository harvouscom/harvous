/**
 * The email that invites someone to a church's staff. Clerk used to send its own.
 *
 * Sent through Cloudflare Email Sending, the sender Harvous's other account notices use. When
 * Resend is set up (docs/CLERK_EXIT.md) this is one of the emails that moves to it.
 */
import { ACCOUNT_EMAIL, cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Names are typed by people; a subject line can't carry their newlines or an essay. */
const oneLine = (value: string, max = 60) => {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function churchStaffInviteUrl(token: string, env: NodeJS.ProcessEnv = process.env): string {
  const origin = (env.PUBLIC_APP_ORIGIN?.trim() || 'https://app.harvous.com').replace(/\/+$/, '');
  return `${origin}/churches/team/${token}`;
}

/** Pure: the email. */
export function buildChurchStaffInviteEmail(input: { churchName: string; inviterFirstName: string | null; url: string }) {
  const church = oneLine(input.churchName);
  const inviter = input.inviterFirstName ? oneLine(input.inviterFirstName, 40) : null;
  const lead = inviter
    ? `${inviter} invited you to join the ${church} team on Harvous.`
    : `You’re invited to join the ${church} team on Harvous.`;
  const about = 'Harvous is a notes app for Bible study. Your church uses it to share what it’s teaching.';
  const small = 'The invite works for 30 days. If you weren’t expecting it, you can ignore this email.';
  return {
    subject: `Join the ${church} team on Harvous`,
    text: [lead, '', about, '', `Join the team: ${input.url}`, '', small].join('\n'),
    html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:480px">
<p style="margin:0 0 12px">${esc(lead)}</p>
<p style="margin:0 0 20px">${esc(about)}</p>
<p style="margin:0 0 20px"><a href="${esc(input.url)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600">Join the team</a></p>
<p style="margin:0;color:#666;font-size:13px">${esc(small)}</p>
</div>`,
  };
}

/** Never throws. False when email isn't set up or the send failed. */
export async function sendChurchStaffInviteEmail(
  input: { to: string; token: string; churchName: string; inviterFirstName: string | null },
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const config = cloudflareEmailConfig(env);
  if (!config) {
    console.error('[church-staff-invite] no email settings; invite not sent');
    return false;
  }
  try {
    const result = await sendCloudflareEmail(
      config,
      { ...ACCOUNT_EMAIL, to: input.to, ...buildChurchStaffInviteEmail({ ...input, url: churchStaffInviteUrl(input.token, env) }) },
      fetchImpl,
    );
    if (!result.ok) console.error('[church-staff-invite] send failed', result.status, result.code);
    return result.ok;
  } catch (error) {
    console.error('[church-staff-invite] send threw', error instanceof Error ? error.message : error);
    return false;
  }
}
