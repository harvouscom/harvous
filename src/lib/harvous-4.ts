/**
 * Whether this build shows the Harvous 4 screens. Off unless the app is built with
 * `VITE_HARVOUS_4=on`, which only the private test site does (scripts/build-test-site.mjs).
 *
 * A constant at build time, so a live build drops the screens instead of carrying them unused.
 */
declare const __HARVOUS_4__: boolean | undefined;

export const HARVOUS_4: boolean = typeof __HARVOUS_4__ !== 'undefined' && __HARVOUS_4__;
