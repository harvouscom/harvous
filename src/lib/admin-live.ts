/** Live updates for Harvous HQ's pages (browser + server). One topic for every admin; it carries kinds, never content. */
export const ADMIN_LIVE_TOPIC = 'admin';

export type AdminChange = 'ticket' | 'church' | 'problem';

/** The queries each kind is shown by. */
export const ADMIN_CHANGE_KEYS: Record<AdminChange, string[]> = {
  ticket: ['admin', 'support'],
  church: ['admin', 'churches'],
  problem: ['admin', 'diagnostics'],
};

export function adminChangeOf(payload: unknown): AdminChange | null {
  const { type, id } = (payload ?? {}) as { type?: unknown; id?: unknown };
  return type === 'admin:changed' && typeof id === 'string' && Object.hasOwn(ADMIN_CHANGE_KEYS, id) ? (id as AdminChange) : null;
}
