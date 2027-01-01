/** Everything the sign-in screens ask the server for. Answers are ours to word, not the server's. */
import { apiUrl } from '../api';

export type Problem =
  | 'wrong-code'
  | 'old-code'
  | 'no-account'
  | 'wrong-password'
  | 'too-many'
  | 'not-sent'
  | 'bad-email'
  | 'sign-in-again'
  | 'taken'
  | 'cancelled'
  | 'offline'
  | 'other';

export class SignInProblem extends Error {
  constructor(readonly kind: Problem) {
    super(kind);
  }
}

const BY_CODE: Record<string, Problem> = {
  INVALID_OTP: 'wrong-code',
  OTP_EXPIRED: 'old-code',
  // The library throws the code away after three wrong tries, so only a new one will do.
  TOO_MANY_ATTEMPTS: 'old-code',
  USER_NOT_FOUND: 'no-account',
  FIRST_TIME: 'no-account',
  INVALID_EMAIL_OR_PASSWORD: 'wrong-password',
  INVALID_EMAIL: 'bad-email',
  CODE_NOT_SENT: 'not-sent',
  EMAIL_TAKEN: 'taken',
  SIGN_IN_AGAIN: 'sign-in-again',
  SESSION_NOT_FRESH: 'sign-in-again',
  SESSION_EXPIRED: 'sign-in-again',
};

async function ask<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      cache: 'no-store',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new SignInProblem('offline');
  }
  const answer = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
  if (res.ok) return answer as T;
  throw new SignInProblem(res.status === 429 ? 'too-many' : (BY_CODE[answer?.code ?? ''] ?? 'other'));
}

export const sendCode = (email: string) => ask('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });

/** Signs in with the code. Throws `no-account`, with the code still good, when nobody has this email. */
export async function signInWithCode(email: string, otp: string): Promise<void> {
  await ask('/api/auth/email-otp/check-verification-otp', { email, otp, type: 'sign-in' });
  await ask('/api/auth/sign-in/email-otp', { email, otp });
}

/** Only after they have been asked: this makes the account. */
export const startFresh = (email: string, otp: string, attribution: object) =>
  ask<{ user: { id: string } }>('/api/auth/sign-in/email-otp', { email, otp, startFresh: true, attribution });

export const signInWithPassword = (email: string, password: string) =>
  ask('/api/auth/sign-in/email', { email, password });

export const savePassword = (newPassword: string, signOutOthers = false) =>
  ask('/api/own-account/password', { newPassword, signOutOthers });

export const saveName = (firstName: string, lastName: string) =>
  ask('/api/user/update-profile', { firstName, lastName });

export const canUsePasskeys = (): boolean => typeof window !== 'undefined' && 'PublicKeyCredential' in window;

/** The device's own sheet was closed, or has nothing to offer. Not an error anyone needs to read. */
const closedSheet = (error: unknown) =>
  error instanceof Error && ['NotAllowedError', 'AbortError', 'InvalidStateError'].includes(error.name);

async function withDevice<T>(use: () => Promise<T>): Promise<T> {
  try {
    return await use();
  } catch (error) {
    throw new SignInProblem(closedSheet(error) ? 'cancelled' : 'other');
  }
}

export async function signInWithPasskey(): Promise<void> {
  const { startAuthentication } = await import('@simplewebauthn/browser');
  const optionsJSON = await ask<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
    '/api/auth/passkey/generate-authenticate-options',
  );
  const response = await withDevice(() => startAuthentication({ optionsJSON }));
  await ask('/api/auth/passkey/verify-authentication', { response });
}

/** What to call a passkey or a signed-in device, from what the browser says it is. */
export function deviceName(userAgent: string | null, touchPoints = 0): string {
  const ua = userAgent ?? '';
  if (/iPhone/.test(ua)) return 'iPhone';
  // An iPad calls itself a Mac, and only the touch screen gives it away.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/CrOS/.test(ua)) return 'Chromebook';
  return /Linux/.test(ua) ? 'Linux computer' : 'Another device';
}

export async function savePasskey(): Promise<void> {
  const { startRegistration } = await import('@simplewebauthn/browser');
  const optionsJSON = await ask<Parameters<typeof startRegistration>[0]['optionsJSON']>(
    '/api/auth/passkey/generate-register-options',
  );
  const response = await withDevice(() => startRegistration({ optionsJSON }));
  const name = deviceName(navigator.userAgent, navigator.maxTouchPoints);
  await ask('/api/auth/passkey/verify-registration', { response, name });
}

/* ---------- Settings ---------- */

export interface OwnAccount {
  email: string;
  otherEmails: string[];
  hasPassword: boolean;
  passkeys: { id: string; name: string | null; createdAt: string | null }[];
  devices: { id: string; userAgent: string | null; usedAt: string; here: boolean }[];
}

export const readAccount = () => ask<OwnAccount>('/api/own-account');

const change = (path: string, body: object = {}) => ask(`/api/own-account${path}`, body);

/** Proves it is still them: most changes below need it an hour after signing in. */
export const sendConfirmCode = () => change('/confirm/send');
export const confirmWithCode = (code: string) => change('/confirm', { code });

export const sendNewEmailCode = (email: string) => change('/emails/send', { email });
export const addEmail = (email: string, code: string) => change('/emails/add', { email, code });
export const makeMainEmail = (email: string) => change('/emails/main', { email });
export const removeEmail = (email: string) => change('/emails/remove', { email });
export const removePassword = () => change('/password/remove');
export const renamePasskey = (id: string, name: string) => change('/passkeys/rename', { id, name });
export const removePasskey = (id: string) => change('/passkeys/remove', { id });
export const signOutDevice = (id: string) => change('/devices/sign-out', { id });
