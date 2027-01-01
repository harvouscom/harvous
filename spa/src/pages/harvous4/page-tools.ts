/** Where the open page's buttons go: a place on its cover, which the page's bar fills. */
import { useSyncExternalStore } from 'react';

let host: HTMLElement | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function setPageToolsHost(next: HTMLElement | null): void {
  host = next;
  tell();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const usePageToolsHost = () => useSyncExternalStore(subscribe, () => host, () => null);

/** The bar holds a page's older versions; the foot of the page opens them. */
let history: (() => void) | null = null;
export function setPageHistory(open: (() => void) | null): void {
  history = open;
}
export const openPageHistory = (otherwise: () => void) => (history ?? otherwise)();

/** Taking the page out of the notebook it lies in, which the page's menu offers beside Delete. */
export type PageRemoval = {
  notebook: string;
  /** Asked first when it cannot simply be undone. */
  warning: string | null;
  run: () => void;
};
let removal: PageRemoval | null = null;
export function setPageRemoval(next: PageRemoval | null): void {
  removal = next;
  tell();
}
export const usePageRemoval = () => useSyncExternalStore(subscribe, () => removal, () => null);
