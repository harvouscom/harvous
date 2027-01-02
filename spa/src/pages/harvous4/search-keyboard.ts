/**
 * An iPhone only raises its keyboard for a field focused during the tap itself, and search arrives a
 * moment after it. So the tap focuses a stand-in, and search takes the keyboard over from it.
 */
let standIn: HTMLInputElement | null = null;

export function holdKeyboard(): void {
  if (standIn || !window.matchMedia('(pointer: coarse)').matches) return;
  standIn = document.createElement('input');
  standIn.setAttribute('aria-hidden', 'true');
  standIn.tabIndex = -1;
  /* 16px, or the phone zooms in on it. */
  standIn.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px';
  document.body.append(standIn);
  standIn.focus({ preventScroll: true });
  window.setTimeout(releaseKeyboard, 4000);
}

export function releaseKeyboard(): void {
  standIn?.remove();
  standIn = null;
}
