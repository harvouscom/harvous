/**
 * The emailed six-digit code. Sent through Cloudflare Email Sending until Resend is set up
 * (docs/CLERK_EXIT.md). Codes are never logged.
 */
import { ACCOUNT_EMAIL, cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';

export type CodePurpose = 'sign-in' | 'email-verification' | 'forget-password' | 'change-email' | 'confirm';

const WORDS: Record<CodePurpose, { subject: string; lead: string }> = {
  'sign-in': { subject: 'is your Harvous code', lead: 'Enter this code to sign in to Harvous.' },
  'email-verification': { subject: 'is your Harvous code', lead: 'Enter this code to confirm your email.' },
  'forget-password': { subject: 'is your Harvous password code', lead: 'Enter this code to choose a new password.' },
  'change-email': { subject: 'is your Harvous code', lead: 'Enter this code to use this email for Harvous.' },
  confirm: { subject: 'is your Harvous code', lead: 'Enter this code in Harvous to confirm it’s you.' },
};

/**
 * Where the button goes. The code rides after the `#`, which a browser keeps to itself, so it
 * never reaches a server log. The app takes it out of the address bar as it opens.
 */
export function signInLink(appOrigin: string, email: string, code: string): string {
  return `${appOrigin}/sign-in#${new URLSearchParams({ code, email })}`;
}

/** Pure: the email. `link` adds the button, and only signing in has one. */
export function buildCodeEmail(code: string, purpose: CodePurpose, minutes: number, link?: string) {
  const { subject } = WORDS[purpose];
  const lead = link ? 'Type this code into Harvous, or tap the button.' : WORDS[purpose].lead;
  const small = `It works for ${minutes} minutes. If you didn’t ask for it, you can ignore this email.`;
  return {
    // The code comes first so it can be read from a notification.
    subject: `${code} ${subject}`,
    text: [lead, '', code, '', ...(link ? [link, ''] : []), small].join('\n'),
    html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:480px">
<p style="margin:0 0 12px">${lead}</p>
<p style="margin:0 0 20px;font-size:32px;font-weight:700;letter-spacing:6px">${code}</p>
${link ? `<p style="margin:0 0 24px"><a href="${link.replace(/&/g, '&amp;')}" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#006eff;color:#ffffff;font-weight:600;text-decoration:none">Sign in to Harvous</a></p>\n` : ''}<p style="margin:0;color:#666;font-size:13px">${small}</p>
</div>`,
  };
}

/** Throws when it can't be sent, so nobody waits for a code that isn't coming. */
export async function sendCodeEmail(input: { to: string; code: string; purpose: CodePurpose; minutes: number; appOrigin: string }): Promise<void> {
  const config = cloudflareEmailConfig(process.env);
  if (!config) throw new Error('sign-in email is not configured');
  const link = input.purpose === 'sign-in' ? signInLink(input.appOrigin, input.to, input.code) : undefined;
  const result = await sendCloudflareEmail(config, { ...ACCOUNT_EMAIL, to: input.to, askedFor: true, ...buildCodeEmail(input.code, input.purpose, input.minutes, link) });
  if (!result.ok) throw new Error(`sign-in email failed: ${result.status} ${result.code}`);
}
