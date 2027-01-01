/**
 * Asking for the newsletter on harvous.com. Typing an address only sends one email to it; nobody
 * joins the list until the button in that email is pressed, so a typo or a prank signs nobody up.
 * Nothing is stored before then: the link itself carries the address, signed.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const DAYS = 7;
const sign = (body: string, secret: string) => createHmac('sha256', secret).update(`newsletter:${body}`).digest('base64url');

export function newsletterToken(email: string, page: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify([email, page, now + DAYS * 86_400_000])).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

/** Who the link was sent to, or null when it is old, altered or not ours. */
export function readNewsletterToken(token: string, secret: string, now = Date.now()): { email: string; page: string } | null {
  const [body, given] = token.split('.');
  if (!body || !given) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(sign(body, secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [email, page, until] = JSON.parse(Buffer.from(body, 'base64url').toString()) as [string, string, number];
  return until > now ? { email, page } : null;
}

/** Trimmed and lowercased, or null when it can't be an address. */
export function cleanEmail(value: unknown): string | null {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]{2,}$/.test(email) ? email : null;
}

/** Pure: the email that checks the address. It names nobody and sells nothing. */
export function buildNewsletterCheckEmail(link: string) {
  const lead = 'Somebody, hopefully you, asked for the Harvous newsletter at this address.';
  const small = `The link works for ${DAYS} days. If it wasn’t you, ignore this email and you won’t hear from us.`;
  return {
    subject: 'Confirm your email for the Harvous newsletter',
    text: [lead, '', `Confirm your email: ${link}`, '', small].join('\n'),
    html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:480px">
<p style="margin:0 0 20px">${lead}</p>
<p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#006eff;color:#ffffff;font-weight:600;text-decoration:none">Confirm email</a></p>
<p style="margin:0;color:#666;font-size:13px">${small}</p>
</div>`,
  };
}
