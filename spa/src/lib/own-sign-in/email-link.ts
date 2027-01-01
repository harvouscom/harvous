/**
 * The button in the sign-in email opens `/sign-in#code=…&email=…`.
 *
 * Read as soon as the app's code runs and wiped from the address bar in the same step, before
 * analytics or a bookmark can see it. If this browser is the one that asked for the code, it is
 * used straight away. Anywhere else the boxes are filled in and the person presses Sign in, so
 * a link somebody was sent can't put them in another person's account without them seeing whose.
 */
const ASKED_KEY = 'harvous-code-asked';
const ASKED_FOR_MS = 10 * 60_000;

export interface EmailLink {
  email: string;
  code: string;
}

export function takeEmailLink(): EmailLink | null {
  if (!window.location.pathname.startsWith('/sign-in') || !window.location.hash) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const code = params.get('code') ?? '';
  const email = params.get('email') ?? '';
  if (!/^\d{6}$/.test(code) || !email.includes('@')) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return { email, code };
}

const normal = (email: string) => email.trim().toLowerCase();

export function rememberAsked(email: string): void {
  try {
    localStorage.setItem(ASKED_KEY, JSON.stringify({ email: normal(email), at: Date.now() }));
  } catch {
    /* they press one more button */
  }
}

export function askedHere(email: string, now = Date.now()): boolean {
  try {
    const asked = JSON.parse(localStorage.getItem(ASKED_KEY) ?? 'null') as { email: string; at: number } | null;
    return asked?.email === normal(email) && now - asked.at < ASKED_FOR_MS;
  } catch {
    return false;
  }
}

/** What the page opened with. Taken once, at load. */
export const openedWith: { link: EmailLink | null } = { link: typeof window === 'undefined' ? null : takeEmailLink() };
