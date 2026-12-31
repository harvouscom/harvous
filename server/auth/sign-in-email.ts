/**
 * The emailed six-digit code. Sent through Cloudflare Email Sending until Resend is set up
 * (docs/CLERK_EXIT.md). Codes are never logged.
 */
import { cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';

export type CodePurpose = 'sign-in' | 'email-verification' | 'forget-password' | 'change-email';

const WORDS: Record<CodePurpose, { subject: string; lead: string }> = {
  'sign-in': { subject: 'is your Harvous code', lead: 'Enter this code to sign in to Harvous.' },
  'email-verification': { subject: 'is your Harvous code', lead: 'Enter this code to confirm your email.' },
  'forget-password': { subject: 'is your Harvous password code', lead: 'Enter this code to choose a new password.' },
  'change-email': { subject: 'is your Harvous code', lead: 'Enter this code to use this email for Harvous.' },
};

/** Pure: the email. */
export function buildCodeEmail(code: string, purpose: CodePurpose, minutes: number) {
  const { subject, lead } = WORDS[purpose];
  const small = `It works for ${minutes} minutes. If you didn’t ask for it, you can ignore this email.`;
  return {
    // The code comes first so it can be read from a notification.
    subject: `${code} ${subject}`,
    text: [lead, '', code, '', small].join('\n'),
    html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:480px">
<p style="margin:0 0 12px">${lead}</p>
<p style="margin:0 0 20px;font-size:32px;font-weight:700;letter-spacing:6px">${code}</p>
<p style="margin:0;color:#666;font-size:13px">${small}</p>
</div>`,
  };
}

/** Throws when it can't be sent, so nobody waits for a code that isn't coming. */
export async function sendCodeEmail(input: { to: string; code: string; purpose: CodePurpose; minutes: number }): Promise<void> {
  const config = cloudflareEmailConfig(process.env);
  if (!config) throw new Error('sign-in email is not configured');
  const result = await sendCloudflareEmail(config, { to: input.to, ...buildCodeEmail(input.code, input.purpose, input.minutes) });
  if (!result.ok) throw new Error(`sign-in email failed: ${result.status} ${result.code}`);
}
