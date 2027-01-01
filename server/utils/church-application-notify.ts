/**
 * "A church asked to join" — the ping to the Harvous team when a request lands in
 * /admin/churches › Requests.
 *
 * Both doors end here: a signed-in staff member asking from the app, and the harvous.com form
 * (which the site's Worker forwards to /api/church-applications/intake). Before this, the queue
 * filled quietly and the only way to know was to go and look.
 *
 * By email through Cloudflare Email Sending (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_EMAIL_API_TOKEN, the
 * same pair the parent-notice script uses), to CHURCH_REQUEST_NOTIFY_EMAIL or derek@harvous.com.
 * Reply goes to the person who asked. Slack is Harvous HQ's job (docs/HARVOUS_HQ.md): it posts each
 * request itself, with buttons.
 *
 * The request row is already committed before this runs and the route does not wait for it, so a
 * failed send can never turn a saved request into an error the applicant sees.
 */
import { cloudflareEmailConfig, sendCloudflareEmail, NOTICE_FROM } from '../family/cloudflare-email';

export const ADMIN_REQUESTS_URL = 'https://app.harvous.com/admin/churches';
const DEFAULT_TO = 'derek@harvous.com';

export type ChurchRequestNotice = {
  source: 'app' | 'site';
  churchName: string;
  city: string | null;
  state: string | null;
  country: string | null;
  applicantName: string | null;
  applicantRole: string | null;
  contactEmail: string | null;
  hmcChurchId: string | null;
  notes: string | null;
  /** True when someone else from this church already has a request waiting. */
  sameChurchWaiting?: boolean;
};

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A subject line can't carry a newline a stranger typed. */
const oneLine = (value: string, max = 60) => {
  const flat = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function rows(n: ChurchRequestNotice): [string, string][] {
  const where = [n.city, n.state, n.country].filter(Boolean).join(', ');
  const out: [string, string][] = [
    ['Church', n.churchName],
    ['Where', where || '—'],
    ['Name', n.applicantName ?? '—'],
    ['Role', n.applicantRole ?? '—'],
    ['Email', n.contactEmail ?? '—'],
    ['From', n.source === 'site' ? 'harvous.com form' : 'In the app (signed in)'],
    ['Directory', n.hmcChurchId ? 'Picked from Here’s My Church' : 'Typed by hand'],
  ];
  if (n.notes) out.push(['Notes', n.notes]);
  return out;
}

/** Pure: the email. */
export function buildChurchRequestEmail(n: ChurchRequestNotice): { subject: string; html: string; text: string } {
  const lead = n.sameChurchWaiting
    ? 'Another person from a church that already has a request waiting asked about Harvous.'
    : 'A church asked to join Harvous.';
  const subject = `Church request: ${oneLine(n.churchName)}`;
  const list = rows(n);
  const text = [lead, '', ...list.map(([k, v]) => `${k}: ${v}`), '', `Review it: ${ADMIN_REQUESTS_URL}`].join('\n');
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p style="margin:0 0 16px">${esc(lead)}</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse">
${list
  .map(
    ([k, v]) =>
      `<tr><td style="padding:4px 16px 4px 0;color:#666;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:4px 0;white-space:pre-line">${esc(v)}</td></tr>`,
  )
  .join('\n')}
</table>
<p style="margin:20px 0 0"><a href="${ADMIN_REQUESTS_URL}" style="color:#1d4ed8">Open Requests in admin</a></p>
<p style="margin:12px 0 0;color:#666;font-size:13px">Replying goes straight to them.</p>
</div>`;
  return { subject, html, text };
}

type Env = Record<string, string | undefined>;

/** Whether email has its settings, so callers can skip the lookups a ping needs. */
export function isChurchRequestNotifyConfigured(env: Env = process.env): boolean {
  return cloudflareEmailConfig(env as NodeJS.ProcessEnv) !== null;
}

/** Sends the email when it is set up. Never throws; returns whether it went out, for logs and tests. */
export async function notifyChurchRequest(
  n: ChurchRequestNotice,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ email: boolean }> {
  const mail = cloudflareEmailConfig(env as NodeJS.ProcessEnv);
  if (!mail) {
    console.warn('[church-request-notify] no email settings; nothing sent.');
    return { email: false };
  }

  const { subject, html, text } = buildChurchRequestEmail(n);
  const to = env.CHURCH_REQUEST_NOTIFY_EMAIL?.trim() || DEFAULT_TO;
  // This email reaches derek@harvous.com through HQ, which already posts every new request. The
  // header keeps it out of Slack. A second person from a waiting church adds no request for HQ to
  // post, so that email is the only word of it and must show.
  const headers = n.sameChurchWaiting ? undefined : { 'X-Harvous-HQ': '1' };
  try {
    const result = await sendCloudflareEmail(
      mail,
      { to, subject, html, text, from: NOTICE_FROM, replyTo: n.contactEmail ?? undefined, headers },
      fetchImpl,
    );
    if (!result.ok) console.error('[church-request-notify] email failed', result.status, result.code);
    return { email: result.ok };
  } catch (error) {
    console.error('[church-request-notify] email threw', error);
    return { email: false };
  }
}
