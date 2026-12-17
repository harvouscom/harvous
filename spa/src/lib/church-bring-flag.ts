/**
 * "Open the church request form when Settings › My Church loads" — set by /churches/start.
 *
 * sessionStorage, not the URL: the shell's path canonicalisation (/prototype/settings/… →
 * /settings/…) drops the query string before Settings mounts, so a `?bring=1` never arrived.
 */
export const CHURCH_BRING_FLAG = 'harvous-church-bring';

export function markChurchBringRequested(): void {
  try {
    sessionStorage.setItem(CHURCH_BRING_FLAG, '1');
  } catch {
    /* private mode — they land on My Church and find the row themselves */
  }
}

/** Whether it is set. Pure read — safe in a useState initializer, which StrictMode runs twice. */
export function readChurchBringRequested(): boolean {
  try {
    return sessionStorage.getItem(CHURCH_BRING_FLAG) === '1';
  } catch {
    return false;
  }
}

/** Clear it once used, from an effect, so a later visit to My Church doesn't reopen the form. */
export function clearChurchBringRequested(): void {
  try {
    sessionStorage.removeItem(CHURCH_BRING_FLAG);
  } catch {
    /* ignore */
  }
}

/**
 * The church picked on /churches/start before sign-up, so My Church opens on it afterwards.
 *
 * localStorage with a day's life, not sessionStorage: sign-up can finish in another tab (an
 * email link), and the pick should still be waiting. Read once and cleared by My Church.
 */
export const CHURCH_START_PICK_KEY = 'harvous-church-start-pick';
const PICK_TTL_MS = 24 * 60 * 60 * 1000;

export type ChurchStartPick = {
  id: string;
  shortId: string;
  name: string;
  city: string;
  state: string;
  address?: string | null;
  country?: string | null;
};

export function saveChurchStartPick(pick: ChurchStartPick, now = Date.now()): void {
  try {
    localStorage.setItem(CHURCH_START_PICK_KEY, JSON.stringify({ pick, at: now }));
  } catch {
    /* private mode — they pick it again in My Church */
  }
}

/** The saved pick, if it is less than a day old. Pure read. */
export function readChurchStartPick(now = Date.now()): ChurchStartPick | null {
  try {
    const raw = localStorage.getItem(CHURCH_START_PICK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { pick?: ChurchStartPick; at?: number };
    if (!parsed.pick?.id || typeof parsed.at !== 'number' || now - parsed.at > PICK_TTL_MS) return null;
    return parsed.pick;
  } catch {
    return null;
  }
}

export function clearChurchStartPick(): void {
  try {
    localStorage.removeItem(CHURCH_START_PICK_KEY);
  } catch {
    /* ignore */
  }
}
