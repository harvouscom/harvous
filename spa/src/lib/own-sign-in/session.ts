/**
 * Who is signed in, when Harvous's own sign-in is on. One answer for the whole app, asked of the
 * server when the app opens; the session itself is a cookie scripts can't read.
 *
 * The first visit after the change is the one with something extra to do. Someone still signed in
 * through Clerk is handed one of our sessions, and is never shown a sign-in page for it.
 */
import { SIGNED_IN_HINT_COOKIE, hasOwnSignedInHint } from '@/lib/own-sign-in';
import { apiUrl } from '../api';

export interface OwnUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  image: string | null;
  createdAt: Date;
  /** They had Harvous before this sign-in did, so they have a Harvous 3 to come from. */
  cameFromClerk: boolean;
}

export type OwnSession = { status: 'loading' } | { status: 'out' } | { status: 'in'; user: OwnUser; sessionId: string };

/** Set once someone signs out here, so a Clerk session left in the browser can't sign them back in. */
const LEFT_CLERK_KEY = 'harvous-left-clerk';
const RECHECK_MS = 60_000;

let session: OwnSession = { status: 'loading' };
let checkedAt = 0;
const listeners = new Set<() => void>();

export const readSession = (): OwnSession => session;
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function settle(next: OwnSession): void {
  session = next;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie =
    next.status === 'in'
      ? `${SIGNED_IN_HINT_COOKIE}=1; path=/; max-age=31536000; SameSite=Lax${secure}`
      : `${SIGNED_IN_HINT_COOKIE}=; path=/; max-age=0; SameSite=Lax${secure}`;
  for (const listener of listeners) listener();
}

type SessionAnswer = { session: { id: string }; user: Record<string, unknown> } | null;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Throws when the server can't be reached, which is not the same as being signed out. */
async function askServer(): Promise<OwnSession> {
  const res = await fetch(apiUrl('/api/auth/get-session'), { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error(`session check failed: ${res.status}`);
  const answer = (await res.json()) as SessionAnswer;
  checkedAt = Date.now();
  if (!answer?.user) return { status: 'out' };
  const { user } = answer;
  return {
    status: 'in',
    sessionId: answer.session.id,
    user: {
      id: text(user.id),
      email: text(user.email),
      firstName: text(user.firstName),
      lastName: text(user.lastName),
      image: text(user.image) || null,
      createdAt: new Date(text(user.createdAt)),
      cameFromClerk: Boolean(user.importedFromClerkAt),
    },
  };
}

function hasClerkToBringAcross(): boolean {
  if (!/(?:^|;\s*)__client_uat(?:_[A-Za-z0-9]+)?=[1-9]/.test(document.cookie)) return false;
  try {
    return localStorage.getItem(LEFT_CLERK_KEY) === null;
  } catch {
    return true;
  }
}

/** Ask again. Screens that change who is signed in, or what they are called, call this when done. */
export async function refreshSession(): Promise<OwnSession> {
  settle(await askServer());
  return session;
}

async function open(attempt = 0): Promise<void> {
  try {
    let next = await askServer();
    if (next.status === 'out' && hasClerkToBringAcross()) {
      const { bringClerkSessionAcross } = await import('./from-clerk');
      // When it can't be done they see the sign-in page, and a code gets them in.
      if (await bringClerkSessionAcross()) next = await askServer();
    }
    settle(next);
  } catch {
    // Offline, or the server is restarting. Nobody is signed out for that: keep asking.
    if (attempt === 0 && !hasOwnSignedInHint(document.cookie) && !hasClerkToBringAcross()) settle({ status: 'out' });
    setTimeout(() => void open(attempt + 1), Math.min(1_000 * 2 ** attempt, 30_000));
  }
}

let opened = false;
/** Called once, by the provider at the top of the app. */
export function openSession(): void {
  if (opened) return;
  opened = true;
  void open();
  // Signed out in another tab, or from another device.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || session.status === 'loading') return;
    if (Date.now() - checkedAt > RECHECK_MS) void refreshSession().catch(() => {});
  });
}

/** Clerk's own cookies, which outlive a sign-out here unless they are taken away too. */
function dropClerkCookies(): void {
  const names = document.cookie.split(';').map((pair) => pair.split('=')[0]!.trim());
  const site = window.location.hostname.split('.').slice(-2).join('.');
  for (const name of names.filter((n) => /^__(?:client_uat|session)(?:_|$)/.test(n))) {
    for (const domain of ['', `; domain=${window.location.hostname}`, `; domain=.${site}`]) {
      document.cookie = `${name}=; path=/; max-age=0${domain}`;
    }
  }
}

export async function signOut(): Promise<void> {
  const res = await fetch(apiUrl('/api/auth/sign-out'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error(`sign-out failed: ${res.status}`);
  try {
    localStorage.setItem(LEFT_CLERK_KEY, '1');
  } catch {
    /* private mode: the cookies below are what matters */
  }
  const clerk = (window as unknown as { Clerk?: { session?: unknown; signOut?: () => Promise<void> } }).Clerk;
  if (clerk?.session) await clerk.signOut?.().catch(() => {});
  dropClerkCookies();
  settle({ status: 'out' });
}
