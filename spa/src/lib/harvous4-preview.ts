/**
 * Harvous 4 preview — the "Quiet desk" direction, behind a switch that is off by default.
 *
 * Proposal: https://claude.ai/artifact/HATY6ZFe258hugsrz29aZr (picked December 10, 2026: look A,
 * topics that can be renamed and pinned, Write always starts a fresh note).
 *
 * Read once, at module load, on purpose. The preview renames things that live in module-level
 * label tables (Folders → Topics), and a label that flips under a mounted list is worse than a
 * reload. So turning it on or off reloads the page, and every reader sees one answer per visit.
 *
 * Turn it on with `?v4=1` on any app URL (or Settings → Appearance), off with `?v4=0`.
 */
const STORAGE_KEY = 'harvous.v4Preview';

function readInitial(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const param = new URLSearchParams(window.location.search).get('v4');
    if (param === '1' || param === '0') {
      window.localStorage.setItem(STORAGE_KEY, param);
      const url = new URL(window.location.href);
      url.searchParams.delete('v4');
      window.history.replaceState(window.history.state, '', url.toString());
    }
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const ENABLED = readInitial();

if (typeof document !== 'undefined' && ENABLED) {
  document.documentElement.dataset.harvous4 = 'preview';
}

/** True when this visit is showing the Harvous 4 preview. Stable for the whole visit. */
export function isHarvous4Preview(): boolean {
  return ENABLED;
}

/** Turns the preview on or off. Reloads, so every label and surface agrees. */
export function setHarvous4Preview(on: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {
    /* Private mode: the URL switch still works for this visit. */
  }
  window.location.reload();
}
