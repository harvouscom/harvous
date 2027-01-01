/**
 * Settings, for an account on Harvous's own sign-in. Everything answers 404 until `BETTER_AUTH=on`.
 *
 *   GET  /api/own-account                  — addresses, passkeys, devices, and whether there is a password
 *   POST /api/own-account/confirm/send     — a code to the main address
 *   POST /api/own-account/confirm          — that code: counts as having just signed in
 *   POST /api/own-account/emails/send|add|main|remove
 *   POST /api/own-account/password         — a first one, or a new one in place of it
 *   POST /api/own-account/password/remove
 *   POST /api/own-account/passkeys/rename|remove  (adding one is Better Auth's /api/auth/passkey/*)
 *   POST /api/own-account/devices/sign-out
 *   POST /api/own-account/photo            — a picture, as a form with `file`
 *   POST /api/own-account/photo/remove
 *
 * A session lasts a year, so being signed in is not enough to change how an account is signed in to.
 * Those changes need a sign-in within the hour, and answer SIGN_IN_AGAIN without one. The app then
 * asks for a code and tries once more. Nobody is ever asked for an old password: the code replaces it.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { db, and, desc, eq, gt, ne, AuthAccounts, AuthPasskeys, AuthSessions } from '../db';
import { isBetterAuthEnabled } from '../auth/config';

const app = new Hono();
const HOUR = 60 * 60_000;

const no = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503, code: string) =>
  c.json({ error: code, code }, status);

/** Who is asking, straight from the session. Never a Clerk one: those accounts change things in Clerk. */
async function whoAsks(c: Context) {
  const { getBetterAuth } = await import('../auth/better-auth');
  return getBetterAuth().api.getSession({ headers: c.req.raw.headers, query: { disableRefresh: true } });
}
type Asker = NonNullable<Awaited<ReturnType<typeof whoAsks>>>;

const justSignedIn = (asker: Asker, within = HOUR) => Date.now() - new Date(asker.session.createdAt).getTime() < within;

/** One change. `recent` is for anything that decides who can get in. */
function change<T extends z.ZodTypeAny>(
  path: string,
  options: { recent: boolean; body: T },
  act: (c: Context, asker: Asker, body: z.infer<T>) => Promise<Response>,
) {
  app.post(`/api/own-account${path}`, async (c) => {
    if (!isBetterAuthEnabled()) return no(c, 404, 'NOT_FOUND');
    c.header('Cache-Control', 'no-store');
    const asker = await whoAsks(c);
    if (!asker) return no(c, 401, 'SIGNED_OUT');
    const body = options.body.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success)
      return no(
        c,
        400,
        'email' in Object(options.body instanceof z.ZodObject ? options.body.shape : {})
          ? 'INVALID_EMAIL'
          : 'BAD_REQUEST',
      );
    if (options.recent && !justSignedIn(asker)) return no(c, 403, 'SIGN_IN_AGAIN');
    return act(c, asker, body.data);
  });
}

const nothing = z.object({});
const address = z.string().trim().toLowerCase().pipe(z.string().email().max(254));
const sixDigits = z.string().regex(/^\d{6}$/);
const done = (c: Context) => c.json({ success: true });

app.get('/api/own-account', async (c) => {
  if (!isBetterAuthEnabled()) return no(c, 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  const asker = await whoAsks(c);
  if (!asker) return no(c, 401, 'SIGNED_OUT');
  const { otherEmails } = await import('../auth/own-account');
  const userId = asker.user.id;
  const [emails, passwords, passkeys, devices] = await Promise.all([
    otherEmails(userId),
    db
      .select({ id: AuthAccounts.id })
      .from(AuthAccounts)
      .where(and(eq(AuthAccounts.userId, userId), eq(AuthAccounts.providerId, 'credential'))),
    db
      .select({ id: AuthPasskeys.id, name: AuthPasskeys.name, createdAt: AuthPasskeys.createdAt })
      .from(AuthPasskeys)
      .where(eq(AuthPasskeys.userId, userId))
      .orderBy(AuthPasskeys.createdAt),
    db
      .select({ id: AuthSessions.id, userAgent: AuthSessions.userAgent, usedAt: AuthSessions.updatedAt })
      .from(AuthSessions)
      .where(and(eq(AuthSessions.userId, userId), gt(AuthSessions.expiresAt, new Date())))
      .orderBy(desc(AuthSessions.updatedAt))
      .limit(50),
  ]);
  return c.json({
    email: asker.user.email,
    otherEmails: emails,
    hasPassword: passwords.length > 0,
    passkeys,
    devices: devices.map((device) => ({ ...device, here: device.id === asker.session.id })),
  });
});

const appOrigin = () => (process.env.PUBLIC_APP_ORIGIN?.trim() || 'https://app.harvous.com').replace(/\/+$/, '');

async function sendCode(
  c: Context,
  userId: string,
  purpose: 'confirm' | 'change-email',
  email: string,
): Promise<Response> {
  const { takeAttempt } = await import('../auth/better-auth');
  if (!takeAttempt('/own-account/code', userId) || !takeAttempt('/own-account/code', email))
    return no(c, 429, 'TOO_MANY');
  try {
    const { sendOwnCode } = await import('../auth/own-codes');
    await sendOwnCode(userId, purpose, email, appOrigin());
    return done(c);
  } catch (error) {
    console.error('[own-account] code not sent', error instanceof Error ? error.message : error);
    return no(c, 503, 'CODE_NOT_SENT');
  }
}

const CODE_ANSWER = { wrong: 'INVALID_OTP', old: 'OTP_EXPIRED' } as const;

change('/confirm/send', { recent: false, body: nothing }, (c, { user }) => sendCode(c, user.id, 'confirm', user.email));

change('/confirm', { recent: false, body: z.object({ code: sixDigits }) }, async (c, { user, session }, { code }) => {
  const { takeOwnCode } = await import('../auth/own-codes');
  const answer = await takeOwnCode(user.id, 'confirm', user.email, code);
  if (answer !== 'ok') return no(c, 400, CODE_ANSWER[answer]);
  await db.update(AuthSessions).set({ createdAt: new Date() }).where(eq(AuthSessions.id, session.id));
  return done(c);
});

change('/emails/send', { recent: true, body: z.object({ email: address }) }, (c, { user }, { email }) =>
  // Whether it belongs to someone else is said only once the code proves it is theirs to ask about.
  sendCode(c, user.id, 'change-email', email),
);

change(
  '/emails/add',
  { recent: true, body: z.object({ email: address, code: sixDigits }) },
  async (c, { user }, { email, code }) => {
    const { takeOwnCode } = await import('../auth/own-codes');
    const answer = await takeOwnCode(user.id, 'change-email', email, code);
    if (answer !== 'ok') return no(c, 400, CODE_ANSWER[answer]);
    const { addEmail } = await import('../auth/own-account');
    return (await addEmail(user.id, email)) ? done(c) : no(c, 409, 'EMAIL_TAKEN');
  },
);

change('/emails/main', { recent: true, body: z.object({ email: address }) }, async (c, { user }, { email }) => {
  const { makeMainEmail } = await import('../auth/own-account');
  return (await makeMainEmail(user.id, email)) ? done(c) : no(c, 404, 'NOT_FOUND');
});

change('/emails/remove', { recent: true, body: z.object({ email: address }) }, async (c, { user }, { email }) => {
  const { removeEmail } = await import('../auth/own-account');
  return (await removeEmail(user.id, email)) ? done(c) : no(c, 404, 'NOT_FOUND');
});

const isPassword = (userId: string) => and(eq(AuthAccounts.userId, userId), eq(AuthAccounts.providerId, 'credential'));

change(
  '/password',
  { recent: false, body: z.object({ newPassword: z.string(), signOutOthers: z.boolean().default(false) }) },
  async (c, asker, { newPassword, signOutOthers }) => {
    const { getBetterAuth, MIN_PASSWORD_LENGTH } = await import('../auth/better-auth');
    const { user, session } = asker;
    const has = (await db.select({ id: AuthAccounts.id }).from(AuthAccounts).where(isPassword(user.id))).length > 0;
    // The first one is offered right after signing in, so it can wait a day. Replacing one can't.
    if (!justSignedIn(asker, has ? HOUR : 24 * HOUR)) return no(c, 403, 'SIGN_IN_AGAIN');
    if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) return no(c, 400, 'PASSWORD_LENGTH');
    const { password, internalAdapter } = await getBetterAuth().$context;
    const hashed = await password.hash(newPassword);
    if (has) await internalAdapter.updatePassword(user.id, hashed);
    else
      await internalAdapter.linkAccount({
        userId: user.id,
        providerId: 'credential',
        accountId: user.id,
        password: hashed,
      });
    if (signOutOthers)
      await db.delete(AuthSessions).where(and(eq(AuthSessions.userId, user.id), ne(AuthSessions.id, session.id)));
    return done(c);
  },
);

change('/password/remove', { recent: true, body: nothing }, async (c, { user }) => {
  await db.delete(AuthAccounts).where(isPassword(user.id));
  return done(c);
});

const mine = (userId: string, id: string) => and(eq(AuthPasskeys.userId, userId), eq(AuthPasskeys.id, id));

change(
  '/passkeys/rename',
  { recent: false, body: z.object({ id: z.string(), name: z.string().trim().min(1).max(60) }) },
  async (c, { user }, { id, name }) => {
    await db.update(AuthPasskeys).set({ name }).where(mine(user.id, id));
    return done(c);
  },
);

change('/passkeys/remove', { recent: true, body: z.object({ id: z.string() }) }, async (c, { user }, { id }) => {
  await db.delete(AuthPasskeys).where(mine(user.id, id));
  return done(c);
});

// Signing a device out only ever closes a door, so it asks nothing more.
change('/devices/sign-out', { recent: false, body: z.object({ id: z.string() }) }, async (c, { user }, { id }) => {
  await db.delete(AuthSessions).where(and(eq(AuthSessions.userId, user.id), eq(AuthSessions.id, id)));
  return done(c);
});

app.post('/api/own-account/photo', async (c) => {
  if (!isBetterAuthEnabled()) return no(c, 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  const asker = await whoAsks(c);
  if (!asker) return no(c, 401, 'SIGNED_OUT');
  const { takeAttempt } = await import('../auth/better-auth');
  if (!takeAttempt('/own-account/photo', asker.user.id)) return no(c, 429, 'TOO_MANY');
  const { PHOTO_MAX_BYTES, savePhoto } = await import('../auth/own-photo');
  // Said before it is read, with room for the form around the file.
  if (Number(c.req.header('content-length') ?? 0) > PHOTO_MAX_BYTES + 10_000) return no(c, 413, 'PHOTO_TOO_BIG');
  const file = (await c.req.formData().catch(() => null))?.get('file');
  if (!file || typeof file === 'string' || file.size === 0) return no(c, 400, 'NOT_A_PICTURE');
  if (file.size > PHOTO_MAX_BYTES) return no(c, 413, 'PHOTO_TOO_BIG');
  const answer = await savePhoto(asker.user.id, Buffer.from(await file.arrayBuffer()));
  if (answer === 'not-a-picture') return no(c, 400, 'NOT_A_PICTURE');
  return answer === 'ok' ? done(c) : no(c, 503, 'PHOTO_NOT_SAVED');
});

change('/photo/remove', { recent: false, body: nothing }, async (c, { user }) => {
  const { removePhoto } = await import('../auth/own-photo');
  await removePhoto(user.id);
  return done(c);
});

export default app;
