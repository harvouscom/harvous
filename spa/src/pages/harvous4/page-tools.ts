/** Where the open page's buttons go: a place on its cover, which the page's bar fills. */
import { useSyncExternalStore } from 'react';

let host: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function setPageToolsHost(next: HTMLElement | null): void {
  host = next;
  listeners.forEach((listener) => listener());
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
