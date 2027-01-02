/**
 * Screens most accounts never reach, opened by address on the test site: `/?try=first-day`.
 * Only what is shown changes. Something you write or start from one of them is saved as usual.
 */
export type Trying = 'first-day' | 'finished' | 'family' | 'child';

export function trying(what: Trying): boolean {
  return new URLSearchParams(window.location.search).get('try') === what;
}
