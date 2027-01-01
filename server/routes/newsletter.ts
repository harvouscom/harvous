/**
 * The newsletter form on harvous.com. Server to server: the site's Worker calls both of these with
 * the secret it already uses for church requests. See server/utils/newsletter.ts.
 *
 *   POST /api/newsletter/join     {email, page}  — emails a link to check the address
 *   POST /api/newsletter/confirm  {token}        — the button behind that link: joins the list
 */
import { Hono } from 'hono';
import { checkRateLimit } from '@/utils/rate-limit';
import { handleAPIError } from '@/utils/error-handling';
import { ACCOUNT_EMAIL, cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';
import { personConfirmedNewsletter } from '../utils/email-contacts';
import { buildNewsletterCheckEmail, cleanEmail, newsletterToken, readNewsletterToken } from '../utils/newsletter';
import { intakeSecretMatches } from '../utils/site-intake';

const app = new Hono();
const DAY = 86_400_000;
/** Nobody can use the form to fill somebody else's inbox. */
const PER_ADDRESS = { maxRequests: 3, windowMs: DAY };
/** Sign-in codes and parents' notices share Cloudflare's daily limit, 200 when last checked. */
const EVERYONE = { maxRequests: 60, windowMs: DAY };

app.use('/api/newsletter/*', async (c, next) => {
  if (!process.env.HARVOUS_SITE_INTAKE_SECRET?.trim()) return c.json({ error: 'Intake not configured', code: 'INTAKE_NOT_CONFIGURED' }, 503);
  if (!intakeSecretMatches(c.req.header('x-harvous-intake-secret'))) return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
  return next();
});

app.post('/api/newsletter/join', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: unknown; page?: unknown } | null;
  const email = cleanEmail(body?.email);
  if (!email) return c.json({ error: 'That doesn’t look like an email address.', code: 'BAD_EMAIL' }, 400);
  const page = typeof body?.page === 'string' ? body.page.slice(0, 200) : '/';

  const mail = cloudflareEmailConfig(process.env);
  if (!mail) return c.json({ error: 'Email is not configured', code: 'EMAIL_NOT_CONFIGURED' }, 503);
  // The same answer as a success: it says nothing about the address, and they already have the email.
  if (!checkRateLimit(null, 'newsletter:address', PER_ADDRESS, email).allowed) return c.json({ ok: true });
  if (!checkRateLimit(null, 'newsletter:everyone', EVERYONE, 'all').allowed) {
    console.error('[newsletter] daily limit for check emails reached');
    return c.json({ error: 'Too many sign-ups today', code: 'TRY_LATER' }, 429);
  }

  const token = newsletterToken(email, page, process.env.HARVOUS_SITE_INTAKE_SECRET!.trim());
  const result = await sendCloudflareEmail(mail, { ...ACCOUNT_EMAIL, to: email, ...buildNewsletterCheckEmail(`https://harvous.com/newsletter/confirm/#${token}`) });
  if (!result.ok) {
    console.error('[newsletter] check email failed', result.status, result.code);
    return c.json({ error: 'The email could not be sent', code: 'SEND_FAILED' }, 502);
  }
  return c.json({ ok: true });
});

app.post('/api/newsletter/confirm', async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown } | null;
    const who = typeof body?.token === 'string' ? readNewsletterToken(body.token, process.env.HARVOUS_SITE_INTAKE_SECRET!.trim()) : null;
    if (!who) return c.json({ error: 'That link has expired.', code: 'BAD_LINK' }, 400);
    await personConfirmedNewsletter(who.email, who.page);
    return c.json({ ok: true });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/newsletter/confirm', action: 'newsletter_confirm' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

export default app;
