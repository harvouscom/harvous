/** The newsletter form: nobody joins by having their address typed in. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ sent: [] as Array<{ to: string; text: string; from?: unknown }>, joined: [] as unknown[], ok: true }));
vi.mock('../../db', () => ({ db: {} }));
vi.mock('../../family/cloudflare-email', async (original) => ({
  ...(await original<typeof import('../../family/cloudflare-email')>()),
  cloudflareEmailConfig: () => ({}),
  sendCloudflareEmail: async (_: unknown, email: { to: string; text: string; from?: unknown }) => (state.sent.push(email), { ok: state.ok }),
}));
vi.mock('../../utils/email-contacts', () => ({ personConfirmedNewsletter: async (...who: unknown[]) => void state.joined.push(who) }));

const { default: app } = await import('../newsletter');
const { cleanEmail, newsletterToken, readNewsletterToken } = await import('../../utils/newsletter');

const post = (path: string, body: unknown, secret = 'shh') =>
  app.request(`/api/newsletter/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-harvous-intake-secret': secret } });

beforeEach(() => {
  Object.assign(state, { sent: [], joined: [], ok: true });
  vi.stubEnv('HARVOUS_SITE_INTAKE_SECRET', 'shh');
});

describe('newsletter', () => {
  it('only listens to harvous.com', async () => {
    expect((await post('join', { email: 'maya@example.com' }, 'wrong')).status).toBe(401);
    expect((await post('confirm', { token: newsletterToken('maya@example.com', '/', 'shh') }, '')).status).toBe(401);
    vi.stubEnv('HARVOUS_SITE_INTAKE_SECRET', '');
    expect((await post('join', { email: 'maya@example.com' })).status).toBe(503);
    expect([state.sent, state.joined]).toEqual([[], []]);
  });

  it('emails a link first, and joins only when it is used', async () => {
    expect((await post('join', { email: ' Maya@Example.com ', page: '/blog/' })).status).toBe(200);
    expect(state.sent[0].to).toBe('maya@example.com');
    expect(state.sent[0].from).toEqual({ address: 'accounts@harvous.com', name: 'Harvous' });
    expect(state.joined).toEqual([]);
    const token = state.sent[0].text.match(/confirm\/#(\S+)/)![1];
    expect((await post('confirm', { token })).status).toBe(200);
    expect(state.joined).toEqual([['maya@example.com', '/blog/']]);
  });

  it('won’t fill somebody’s inbox, and doesn’t say why', async () => {
    for (let i = 0; i < 5; i++) expect((await post('join', { email: 'ruth@example.com' })).status).toBe(200);
    expect(state.sent).toHaveLength(3);
  });

  it('says so when the email could not go out', async () => {
    state.ok = false;
    expect((await post('join', { email: 'sam@example.com' })).status).toBe(502);
  });

  it('refuses old, altered and foreign links', async () => {
    const token = newsletterToken('maya@example.com', '/', 'shh', 0);
    expect(readNewsletterToken(token, 'shh', 1000)).toEqual({ email: 'maya@example.com', page: '/' });
    expect(readNewsletterToken(token, 'shh', 8 * 86_400_000)).toBeNull();
    expect(readNewsletterToken(token, 'other', 1000)).toBeNull();
    const other = newsletterToken('ruth@example.com', '/', 'shh', 0);
    expect(readNewsletterToken(`${other.split('.')[0]}.${token.split('.')[1]}`, 'shh', 1000)).toBeNull();
    for (const bad of ['', 'x', 'x.y', 7]) expect((await post('confirm', { token: bad })).status).toBe(400);
    expect(state.joined).toEqual([]);
  });

  it('takes addresses and nothing else', () => {
    expect(['a@b.co', 'first.last+tag@sub.example.com'].map(cleanEmail)).not.toContain(null);
    for (const bad of ['a@b', 'a b@c.co', 'a@b.co,d@e.co', '<a@b.co>', 'a@b.co\nBcc: x@y.co', '', null]) expect(cleanEmail(bad)).toBeNull();
  });
});
