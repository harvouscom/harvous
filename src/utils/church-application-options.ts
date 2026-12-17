/**
 * The tap answers on "Bring {church} to Harvous" (Settings › My Church), shared by the form and
 * the server that checks it.
 *
 * Stored as their labels, not keys: the only reader is a Harvous admin in /admin/churches, and
 * "Small groups, Sunday school" needs no lookup table to read. The server keeps only labels it
 * knows, so a renamed option never lets free text in through a chip.
 */

/** "Your role". "Something else" opens a text field; what they type is stored instead. */
export const CHURCH_APPLICATION_ROLES = [
  'Lead pastor',
  'Associate pastor',
  'Discipleship or education',
  'Kids or youth',
  'Church staff',
  'Volunteer leader',
] as const;

/** "What would you start with?" Any number. */
export const CHURCH_APPLICATION_MINISTRIES = [
  'Small groups',
  'Sunday school',
  'Kids',
  'Youth',
  'Sermon series',
  'New members',
] as const;

/** "When would you like to start?" One. */
export const CHURCH_APPLICATION_START_WHEN = ['Right away', 'After Christmas', 'Later in 2027'] as const;

/** "About how many on a Sunday?" One. */
export const CHURCH_APPLICATION_SUNDAY_SIZES = ['Under 100', '100 to 300', '300 to 1,000', 'Over 1,000'] as const;

/** Pure: keep the known ministries, in the order the form lists them, joined for storage. */
export function cleanMinistries(raw: unknown): string | null {
  const given = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const picked = new Set(given.map((v) => (typeof v === 'string' ? v.trim() : '')));
  const kept = CHURCH_APPLICATION_MINISTRIES.filter((label) => picked.has(label));
  return kept.length ? kept.join(', ') : null;
}

/** Pure: one of `options`, or null. */
export function cleanChoice<T extends readonly string[]>(raw: unknown, options: T): T[number] | null {
  return typeof raw === 'string' && (options as readonly string[]).includes(raw.trim())
    ? (raw.trim() as T[number])
    : null;
}
