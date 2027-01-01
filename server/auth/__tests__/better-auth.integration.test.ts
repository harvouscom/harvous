/**
 * Harvous's own sign-in, end to end over HTTP, against a real Postgres: someone new, someone coming
 * from Clerk, and what must never happen to either.
 *
 * Runs only with AUTH_TEST_DATABASE_URL pointing at a local, disposable database that has the schema
 * pushed (`SUPABASE_DIRECT_URL=<url> npx drizzle-kit push --force`). Any other host is refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LOCAL = vi.hoisted(() => {
  const url = process.env.AUTH_TEST_DATABASE_URL;
  const local = Boolean(url && /^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url));
  if (local) {
    process.env.SUPABASE_DATABASE_URL = url;
    process.env.SUPABASE_DIRECT_URL = url;
  }
  return local;
});
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; code: string }>, fail: false }));
vi.mock('../sign-in-email', () => ({
  sendCodeEmail: async ({ to, code }: { to: string; code: string }) => {
    if (mail.fail) throw new Error('mail down');
    mail.sent.push({ to, code });
  },
}));
const files = vi.hoisted(() => new Map<string, Buffer>());
vi.mock('../../utils/object-storage', () => ({
  isObjectStorageConfigured: () => true,
  putObject: async (_bucket: string, key: string, body: Buffer) => void files.set(key, body),
  removeObjects: async (_bucket: string, keys: string[]) => keys.forEach((key) => files.delete(key)),
}));
vi.mock('@clerk/backend', async (original) => ({
  ...(await original<typeof import('@clerk/backend')>()),
  // A Clerk session token in these tests is just the user id.
  verifyToken: async (token: string) => ({ sub: token }),
}));

import { Hono } from 'hono';
import { db, eq, AuthEmailAliases, AuthSessions, AuthUsers, EmailContacts, UserMetadata } from '../../db';
import { clerkAuth, getAuth } from '../../middleware/auth';
import { deleteOwnSignIn } from '../../utils/delete-account';
import { getCachedUserData } from '../../utils/user-cache';
import authRoutes from '../../routes/auth';
import ownAccountRoutes from '../../routes/own-account';
import { __resetAttempts, __resetBetterAuth, getBetterAuth } from '../better-auth';

const run = LOCAL ? describe : describe.skip;
const ORIGIN = 'https://app.harvous.com';
const app = new Hono();
app.use('/api/*', clerkAuth);
app.route('/', authRoutes);
app.route('/', ownAccountRoutes);
for (const path of ['/api/whoami', '/api/realtime/authorize', '/api/child-accounts/whoami']) app.get(path, (c) => c.json({ userId: getAuth(c).userId, source: getAuth(c).source ?? null }));

let n = 0;
let people: Array<Record<string, unknown>> = [];
let clerkStatus = 200;
let ip = '';
const unique = (name: string) => `${name}-${Date.now().toString(36)}-${++n}@example.com`;

function clerkPerson(id: string, emails: Array<[string, boolean]>, name = 'Sam') {
  const person = {
    id, first_name: name, last_name: 'Reed', image_url: 'https://img.example/s.png', has_image: true, created_at: 1_700_000_000_000,
    primary_email_address_id: 'e0',
    email_addresses: emails.map(([email_address, ok], i) => ({ id: `e${i}`, email_address, verification: { status: ok ? 'verified' : 'unverified' } })),
  };
  people.push(person);
  return person;
}

const post = (path: string, body: unknown, cookie = '') =>
  app.request(`${ORIGIN}${path}`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie, 'X-Forwarded-For': ip },
  });
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const whoami = async (cookie: string) => (await app.request(`${ORIGIN}/api/whoami`, { headers: { Cookie: cookie } })).json();

async function signIn(email: string) {
  const asked = await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
  expect(asked.status).toBe(200);
  const res = await post('/api/auth/sign-in/email-otp', { email, otp: mail.sent.at(-1)!.code, startFresh: true });
  return { res, cookie: cookieOf(res) };
}

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH', 'on');
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-that-is-long-enough-for-the-check');
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
  vi.stubEnv('PUBLIC_APP_ORIGIN', ORIGIN);
  people = [];
  ip = `203.0.113.${++n % 250}`;
  clerkStatus = 200;
  mail.sent = [];
  mail.fail = false;
  __resetAttempts();
  __resetBetterAuth();
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname !== 'api.clerk.com') throw new Error(`unexpected call to ${url.hostname}`);
    if (clerkStatus !== 200) return new Response('{}', { status: clerkStatus });
    const email = url.searchParams.get('email_address');
    if (email) return Response.json(people.filter((p) => (p.email_addresses as Array<{ email_address: string }>).some((e) => e.email_address === email)));
    const person = people.find((p) => url.pathname.endsWith(`/users/${p.id as string}`));
    return person ? Response.json(person) : new Response('{}', { status: 404 });
  }));
});

run('own sign-in', () => {
  it('starts a new account from an emailed code, once, for a year', async () => {
    const email = unique('new');
    const { res, cookie } = await signIn(email);
    expect(res.status).toBe(200);
    const set = res.headers.getSetCookie().join('\n');
    expect(set).toContain('__Secure-harvous.session_token=');
    expect(set).toMatch(/Max-Age=31536000/);
    expect(set).toMatch(/HttpOnly/i);

    const me = await whoami(cookie);
    expect(me).toEqual({ userId: expect.stringMatching(/^user_[A-Za-z0-9]{27}$/), source: 'harvous' });
    const [contact] = await db.select().from(EmailContacts).where(eq(EmailContacts.email, email));
    expect(contact?.userId).toBe(me.userId);
    // Their profile is made without Clerk knowing them.
    expect((await getCachedUserData(me.userId)).email).toBe(email);

    const again = await post('/api/auth/sign-in/email-otp', { email, otp: mail.sent.at(-1)!.code });
    expect(again.status).toBe(400);
  });

  it('gives someone from Clerk the account their notes are in, by any confirmed address', async () => {
    const main = unique('main');
    const other = unique('other');
    const unproven = unique('unproven');
    clerkPerson(`user_clerk${Date.now()}${++n}`, [[main, true], [other, true], [unproven, false]]);
    const id = people[0]!.id as string;

    expect((await whoami((await signIn(other)).cookie)).userId).toBe(id);
    expect((await whoami((await signIn(main.toUpperCase())).cookie)).userId).toBe(id);
    expect((await whoami((await signIn(unproven)).cookie)).userId).not.toBe(id);
    const [user] = await db.select().from(AuthUsers).where(eq(AuthUsers.id, id));
    expect(user).toMatchObject({ email: main, firstName: 'Sam', emailVerified: true });
    expect(await db.select().from(AuthEmailAliases).where(eq(AuthEmailAliases.userId, id))).toHaveLength(1);
  });

  it('makes nobody a second account when Clerk cannot be asked, or missed them', async () => {
    const email = unique('returning');
    clerkStatus = 500;
    await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    const code = mail.sent.at(-1)?.code ?? '000000';
    expect((await post('/api/auth/sign-in/email-otp', { email, otp: code, startFresh: true })).status).toBeGreaterThanOrEqual(400);
    expect(await db.select().from(AuthUsers).where(eq(AuthUsers.email, email))).toHaveLength(0);

    // Clerk closed, and an old member whose account was never brought across.
    vi.stubEnv('CLERK_SECRET_KEY', '');
    await db.insert(UserMetadata).values({ id: `m_${email}`, userId: `user_old${n}x${Date.now()}`, email, createdAt: new Date() } as never);
    await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    const late = mail.sent.at(-1)?.code ?? '000000';
    expect((await post('/api/auth/sign-in/email-otp', { email, otp: late, startFresh: true })).status).toBeGreaterThanOrEqual(400);
    expect(await db.select().from(AuthUsers).where(eq(AuthUsers.email, email))).toHaveLength(0);
  });

  it('asks before it starts an account for an address nobody has used', async () => {
    const email = unique('typo');
    await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    const otp = mail.sent.at(-1)!.code;
    const check = await post('/api/auth/email-otp/check-verification-otp', { email, otp, type: 'sign-in' });
    expect([check.status, (await check.json()).code]).toEqual([400, 'USER_NOT_FOUND']);
    // Asking used nothing up, and an app that never asked can't skip the question.
    await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    const unasked = await post('/api/auth/sign-in/email-otp', { email, otp: mail.sent.at(-1)!.code });
    expect([unasked.status, (await unasked.json()).code]).toEqual([409, 'FIRST_TIME']);
    expect(await db.select().from(AuthUsers).where(eq(AuthUsers.email, email))).toHaveLength(0);

    await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    const last = mail.sent.at(-1)!.code;
    await post('/api/auth/email-otp/check-verification-otp', { email, otp: last, type: 'sign-in' });
    const res = await post('/api/auth/sign-in/email-otp', { email, otp: last, startFresh: true, attribution: { marketingSource: 'guest', other: 'x' } });
    expect(res.status).toBe(200);
    const [contact] = await db.select().from(EmailContacts).where(eq(EmailContacts.email, email));
    expect(contact?.signupAttribution).toEqual({ marketingSource: 'guest' });
  });

  it('adds a first password of ten characters, only to someone who just signed in', async () => {
    const email = unique('first-pw');
    const { cookie } = await signIn(email);
    expect((await post('/api/own-account/password', { newPassword: 'a long one here' })).status).toBe(401);
    expect((await post('/api/own-account/password', { newPassword: 'too short' }, cookie)).status).toBe(400);
    expect((await post('/api/own-account/password', { newPassword: 'a lamp to my feet' }, cookie)).status).toBe(200);
    expect((await post('/api/auth/sign-in/email', { email, password: 'a lamp to my feet' })).status).toBe(200);
    const { userId } = await whoami(cookie);
    await db.update(AuthSessions).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(AuthSessions.userId, userId));
    expect((await post('/api/own-account/password', { newPassword: 'another long one' }, cookie)).status).toBe(403);
  });

  it('lets a live-updates token open live updates and nothing else', async () => {
    const { cookie } = await signIn(unique('live'));
    const { userId } = await whoami(cookie);
    const { token } = await (await app.request(`${ORIGIN}/api/auth-move/live`, { headers: { Cookie: cookie } })).json();
    const as = async (path: string, t: string) => (await app.request(`${ORIGIN}${path}`, { headers: { Authorization: `Bearer ${t}` } })).json();
    expect((await as('/api/realtime/authorize', token)).userId).toBe(userId);
    expect((await as('/api/realtime/authorize', `${token}x`)).userId).toBeNull();
    expect((await as('/api/whoami', token).catch(() => ({ userId: null }))).userId).not.toBe(userId);
  });

  it('takes a cookie for child accounts only beside an Authorization header', async () => {
    const { cookie } = await signIn(unique('parent'));
    const ask = async (headers: Record<string, string>) => (await app.request(`${ORIGIN}/api/child-accounts/whoami`, { headers: { Cookie: cookie, ...headers } })).json();
    expect((await ask({})).userId).toBeNull();
    expect((await ask({ Authorization: 'Bearer harvous' })).source).toBe('harvous');
  });

  it('swaps a live Clerk session quietly, and needs one to do it', async () => {
    const id = `user_swap${++n}x${Date.now()}`;
    clerkPerson(id, [[unique('swap'), true]]);
    expect((await post('/api/auth-move/session', {})).status).toBe(401);
    const res = await post('/api/auth-move/session', {}, `__session=${id}`);
    expect(res.status).toBe(200);
    expect(await whoami(cookieOf(res))).toEqual({ userId: id, source: 'harvous' });
    expect(await whoami(`__session=${id}`)).toEqual({ userId: id, source: null });

    const nobody = `user_noemail${++n}`;
    clerkPerson(nobody, [[unique('x'), false]]);
    expect((await post('/api/auth-move/session', {}, `__session=${nobody}`)).status).toBe(409);
  });

  it('keeps the server-only and password sign-up doors shut', async () => {
    for (const path of ['/start-session-for', '/startSessionFor', '/harvous-move/start-session-for', '/set-password']) {
      expect((await post(`/api/auth${path}`, { userId: 'user_x', newPassword: 'long enough' })).status).toBe(404);
    }
    const res = await post('/api/auth/sign-up/email', { email: unique('pw'), password: 'long enough', name: '' });
    expect(res.status).toBe(400);
  });

  it('signs in with a password added later, and stops guessing at one', async () => {
    const email = unique('pw');
    const { cookie } = await signIn(email);
    const headers = new Headers({ Cookie: cookie });
    await getBetterAuth().api.setPassword({ body: { newPassword: 'still waters run' }, headers });
    expect((await post('/api/auth/sign-in/email', { email, password: 'still waters run' })).status).toBe(200);
    for (let i = 0; i < 9; i += 1) await post('/api/auth/sign-in/email', { email, password: 'wrong' });
    expect((await post('/api/auth/sign-in/email', { email, password: 'still waters run' })).status).toBe(429);
  });

  it('offers a passkey for this site to someone signed in', async () => {
    const { cookie } = await signIn(unique('key'));
    const res = await app.request(`${ORIGIN}/api/auth/passkey/generate-register-options`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    expect((await res.json()).rp).toEqual({ name: 'Harvous', id: 'app.harvous.com' });
    expect((await app.request(`${ORIGIN}/api/auth/passkey/generate-register-options`)).status).toBe(401);
  });

  it('lets a whole room sign in from one address, but not without end', async () => {
    const asks = await Promise.all(Array.from({ length: 30 }, () =>
      post('/api/auth/email-otp/send-verification-otp', { email: unique('room'), type: 'sign-in' })));
    expect(asks.every((r) => r.status === 200)).toBe(true);
    const one = unique('inbox');
    const statuses = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await post('/api/auth/email-otp/send-verification-otp', { email: one, type: 'sign-in' })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('says so when the email could not be sent', async () => {
    mail.fail = true;
    expect((await post('/api/auth/email-otp/send-verification-otp', { email: unique('down'), type: 'sign-in' })).status).toBe(503);
  });

  it('ends every session when the account goes or the person signs out', async () => {
    const { cookie } = await signIn(unique('bye'));
    const { userId } = await whoami(cookie);
    expect((await post('/api/auth/sign-out', {}, cookie)).status).toBe(200);
    expect((await whoami(cookie)).userId).toBeNull();
    const second = await signIn(unique('gone'));
    await deleteOwnSignIn((await whoami(second.cookie)).userId);
    expect((await whoami(second.cookie)).userId).toBeNull();
    expect(userId).toBeTruthy();
  });

  it('is not there at all while the setting is off', async () => {
    const { cookie } = await signIn(unique('off'));
    vi.stubEnv('BETTER_AUTH', '');
    expect((await whoami(cookie)).userId).toBeNull();
    expect((await post('/api/auth/email-otp/send-verification-otp', { email: 'a@b.co', type: 'sign-in' })).status).toBe(404);
    expect((await post('/api/auth-move/session', {}, '__session=user_x')).status).toBe(404);
  });

  describe('Settings', () => {
    const settings = async (cookie: string) => (await app.request(`${ORIGIN}/api/own-account`, { headers: { Cookie: cookie } })).json();
    const waitAWhile = (userId: string, hours = 2) =>
      db.update(AuthSessions).set({ createdAt: new Date(Date.now() - hours * 3_600_000) }).where(eq(AuthSessions.userId, userId));
    const code = () => mail.sent.at(-1)!.code;
    const other = (right: string) => (right === '000000' ? '000001' : '000000');
    const own = (path: string, body: unknown, cookie: string) => post(`/api/own-account${path}`, body, cookie);

    async function someone(name = 'set') {
      const email = unique(name);
      const { cookie } = await signIn(email);
      return { email, cookie, id: (await whoami(cookie)).userId as string };
    }

    describe('the photo', () => {
      const picture = async (width = 900, height = 600) => {
        const { default: sharp } = await import('sharp');
        return sharp({ create: { width, height, channels: 3, background: '#2bb5ff' } })
          .withExif({ IFD0: { Make: 'Phone' } }).jpeg().toBuffer();
      };
      const send = (bytes: Buffer | null, cookie: string) => {
        const form = new FormData();
        if (bytes) form.append('file', new File([new Uint8Array(bytes)], 'photo'));
        return app.request(`${ORIGIN}/api/own-account/photo`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie } });
      };
      const imageOf = async (id: string) => (await db.select().from(AuthUsers).where(eq(AuthUsers.id, id)))[0]?.image;
      const keyOf = (url?: string | null) => url!.split('/attachments/')[1];

      it('is made square, loses what the phone wrote in it, and shows for everyone else', async () => {
        const { cookie, id } = await someone('photo');
        await getCachedUserData(id);
        expect((await send(await picture(), cookie)).status).toBe(200);
        const url = await imageOf(id);
        expect(url).toMatch(/\/attachments\/profile-photos\/[0-9a-f-]{36}\.jpg$/);
        expect(url).not.toContain(id);
        const { default: sharp } = await import('sharp');
        const kept = await sharp(files.get(keyOf(url))!).metadata();
        expect([kept.width, kept.height, kept.format, kept.exif]).toEqual([512, 512, 'jpeg', undefined]);
        expect((await getCachedUserData(id)).profileImageUrl).toBe(url);
      });

      it('leaves no old file behind when it is changed, removed, or the account goes', async () => {
        const { cookie, id } = await someone('photo-old');
        await getCachedUserData(id);
        await send(await picture(), cookie);
        const first = keyOf(await imageOf(id));
        await send(await picture(300, 800), cookie);
        const second = keyOf(await imageOf(id));
        expect([files.has(first), files.has(second)]).toEqual([false, true]);
        expect((await own('/photo/remove', {}, cookie)).status).toBe(200);
        expect([await imageOf(id), files.has(second)]).toEqual([null, false]);
        expect((await db.select().from(UserMetadata).where(eq(UserMetadata.userId, id)))[0].profileImageUrl).toBeNull();
        await send(await picture(), cookie);
        const third = keyOf(await imageOf(id));
        await deleteOwnSignIn(id);
        expect(files.has(third)).toBe(false);
      });

      it('says no to what is not a picture, and to anyone signed out', async () => {
        const { cookie, id } = await someone('photo-no');
        for (const bytes of [Buffer.from('<svg onload="x">'), null]) {
          const res = await send(bytes, cookie);
          expect([res.status, (await res.json()).code]).toEqual([400, 'NOT_A_PICTURE']);
        }
        expect((await send(Buffer.alloc(10 * 1024 * 1024 + 20_000), cookie)).status).toBe(413);
        expect(await imageOf(id)).toBeNull();
        expect((await send(await picture(), '')).status).toBe(401);
        vi.stubEnv('BETTER_AUTH', '');
        expect((await send(await picture(), cookie)).status).toBe(404);
      });

      it('can’t be pointed at another server', async () => {
        const { cookie, id } = await someone('photo-url');
        expect((await post('/api/auth/update-user', { image: 'https://elsewhere.example/x.png' }, cookie)).status).toBe(404);
        expect(await imageOf(id)).toBeNull();
      });
    });

    it('answers nobody who is signed out, and nothing while it is off', async () => {
      expect((await app.request(`${ORIGIN}/api/own-account`)).status).toBe(401);
      expect((await own('/password/remove', {}, '')).status).toBe(401);
      vi.stubEnv('BETTER_AUTH', '');
      expect((await app.request(`${ORIGIN}/api/own-account`)).status).toBe(404);
      expect((await own('/password/remove', {}, '')).status).toBe(404);
    });

    it('asks for a code before changing how someone gets in, when they signed in a while ago', async () => {
      const me = await someone();
      await waitAWhile(me.id);
      const refused = await own('/emails/send', { email: unique('x') }, me.cookie);
      expect([refused.status, (await refused.json()).code]).toEqual([403, 'SIGN_IN_AGAIN']);
      for (const [path, body] of [['/password/remove', {}], ['/passkeys/remove', { id: 'x' }], ['/emails/main', { email: 'x@example.com' }]] as const) {
        expect((await own(path, body, me.cookie)).status).toBe(403);
      }

      expect((await own('/confirm/send', {}, me.cookie)).status).toBe(200);
      expect(mail.sent.at(-1)!.to).toBe(me.email);
      const right = code();
      expect((await own('/confirm', { code: other(right) }, me.cookie)).status).toBe(400);
      expect((await own('/confirm', { code: right }, me.cookie)).status).toBe(200);
      expect((await own('/emails/send', { email: unique('x') }, me.cookie)).status).toBe(200);
      expect((await own('/confirm', { code: right }, me.cookie)).status).toBe(400);
    });

    it('throws a code away after three wrong tries', async () => {
      const me = await someone();
      await own('/confirm/send', {}, me.cookie);
      const right = code();
      for (let i = 0; i < 3; i++) await own('/confirm', { code: other(right) }, me.cookie);
      const res = await own('/confirm', { code: right }, me.cookie);
      expect([res.status, (await res.json()).code]).toEqual([400, 'OTP_EXPIRED']);
    });

    it('adds an address, signs in with it, makes it the main one and removes the old', async () => {
      const me = await someone();
      const added = unique('added');
      await own('/emails/send', { email: added.toUpperCase() }, me.cookie);
      expect(mail.sent.at(-1)!.to).toBe(added);
      expect((await own('/emails/add', { email: added, code: code() }, me.cookie)).status).toBe(200);
      expect((await settings(me.cookie)).otherEmails).toEqual([added]);
      expect((await whoami((await signIn(added)).cookie)).userId).toBe(me.id);

      expect((await own('/emails/main', { email: added }, me.cookie)).status).toBe(200);
      expect(await settings(me.cookie)).toMatchObject({ email: added, otherEmails: [me.email] });
      expect((await getCachedUserData(me.id)).email).toBe(added);
      const [contact] = await db.select().from(EmailContacts).where(eq(EmailContacts.userId, me.id));
      expect(contact?.email).toBe(added);

      expect((await own('/emails/remove', { email: added }, me.cookie)).status).toBe(404);
      expect((await own('/emails/remove', { email: me.email }, me.cookie)).status).toBe(200);
      expect((await whoami((await signIn(me.email)).cookie)).userId).not.toBe(me.id);
    });

    it('does not let Clerk bring back an address that was removed', async () => {
      const main = unique('main');
      const old = unique('old');
      clerkPerson(`user_settings${Date.now()}`, [[main, true], [old, true]]);
      const id = people[0]!.id as string;
      const { cookie } = await signIn(main);
      expect((await settings(cookie)).otherEmails).toEqual([old]);
      expect((await own('/emails/remove', { email: old }, cookie)).status).toBe(200);
      expect((await whoami((await signIn(old)).cookie)).userId).not.toBe(id);
      expect((await settings(cookie)).otherEmails).toEqual([]);
    });

    it('never takes an address from someone else, here or in Clerk', async () => {
      const me = await someone();
      const them = await someone('them');
      const inClerk = unique('clerk');
      clerkPerson(`user_theirs${Date.now()}`, [[inClerk, true]]);
      for (const email of [them.email, inClerk]) {
        await own('/emails/send', { email }, me.cookie);
        const res = await own('/emails/add', { email, code: code() }, me.cookie);
        expect([res.status, (await res.json()).code]).toEqual([409, 'EMAIL_TAKEN']);
      }
      expect((await settings(me.cookie)).otherEmails).toEqual([]);
      // A code sent for my account is no use to another one.
      const mine = unique('mine');
      await own('/emails/send', { email: mine }, me.cookie);
      expect((await own('/emails/add', { email: mine, code: code() }, them.cookie)).status).toBe(400);
    });

    it('sets a password, replaces it without the old one, signs the others out and removes it', async () => {
      const me = await someone();
      const elsewhere = (await signIn(me.email)).cookie;
      const withPassword = (password: string) => post('/api/auth/sign-in/email', { email: me.email, password });
      expect((await own('/password', { newPassword: 'a lamp to my feet' }, me.cookie)).status).toBe(200);
      expect((await withPassword('a lamp to my feet')).status).toBe(200);
      await waitAWhile(me.id);
      expect((await own('/password', { newPassword: 'a light to my path' }, me.cookie)).status).toBe(403);
      await waitAWhile(me.id, 0);
      expect((await own('/password', { newPassword: 'a light to my path', signOutOthers: true }, me.cookie)).status).toBe(200);
      expect((await withPassword('a lamp to my feet')).status).toBe(401);
      expect((await whoami(elsewhere)).userId).toBeNull();
      expect((await whoami(me.cookie)).userId).toBe(me.id);
      expect((await settings(me.cookie)).hasPassword).toBe(true);
      expect((await own('/password/remove', {}, me.cookie)).status).toBe(200);
      expect((await withPassword('a light to my path')).status).toBe(401);
    });

    it('lists devices and signs out only their own', async () => {
      const me = await someone();
      const them = await someone('them');
      const elsewhere = (await signIn(me.email)).cookie;
      const { devices } = await settings(me.cookie);
      expect(devices.filter((d: { here: boolean }) => d.here)).toHaveLength(1);
      const away = devices.find((d: { here: boolean }) => !d.here);
      await own('/devices/sign-out', { id: away.id }, them.cookie);
      expect((await whoami(elsewhere)).userId).toBe(me.id);
      await own('/devices/sign-out', { id: away.id }, me.cookie);
      expect((await whoami(elsewhere)).userId).toBeNull();
    });
  });
});
