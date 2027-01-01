/** Who an email is from, who gets it, and when. Written beside the email, and saved with it. */
export const EMAIL_WHO = [
  ['everyone', 'Everyone'],
  ['members', 'Members'],
  ['email-only', 'Email only'],
] as const;
export const EMAIL_LAST_VISIT = [
  ['any', 'Any time'],
  ['30', 'Over 30 days ago'],
  ['90', 'Over 90 days ago'],
  ['none', 'None recorded'],
] as const;

export type EmailDelivery = {
  fromName: string;
  replyTo: string;
  who: (typeof EMAIL_WHO)[number][0];
  /** Members only: somebody with no account has no visits. */
  lastVisit: (typeof EMAIL_LAST_VISIT)[number][0];
  /** Tags from Admin › People. Empty means don't look. */
  withTag: string;
  withoutTag: string;
  /** When to send, or null for as soon as it's approved. */
  at: string | null;
};

export const DEFAULT_DELIVERY: EmailDelivery = {
  fromName: 'Derek from Harvous',
  replyTo: 'derek@harvous.com',
  who: 'everyone',
  lastVisit: 'any',
  withTag: '',
  withoutTag: '',
  at: null,
};

/** Takes what it understands and uses the default for the rest. */
export function cleanDelivery(value: unknown): EmailDelivery {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const d = DEFAULT_DELIVERY;
  const line = (x: unknown, otherwise: string) => (typeof x === 'string' ? x.replace(/[\s<>"]+/g, ' ').slice(0, 120) : otherwise);
  const tag = (x: unknown) => (typeof x === 'string' ? x.slice(0, 120) : '');
  const one = <T extends string>(x: unknown, all: ReadonlyArray<readonly [T, string]>, otherwise: T) => all.find(([id]) => id === x)?.[0] ?? otherwise;
  const who = one(v.who, EMAIL_WHO, d.who);
  const at = typeof v.at === 'string' ? new Date(v.at) : null;
  return {
    fromName: line(v.fromName, d.fromName),
    replyTo: line(v.replyTo, d.replyTo).trim(),
    who,
    lastVisit: who === 'members' ? one(v.lastVisit, EMAIL_LAST_VISIT, d.lastVisit) : 'any',
    withTag: tag(v.withTag),
    withoutTag: tag(v.withoutTag),
    at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
  };
}

export function deliveryProblems(delivery: EmailDelivery, now = new Date()): string[] {
  const problems: string[] = [];
  if (!delivery.fromName.trim()) problems.push('Say who it’s from.');
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(delivery.replyTo)) problems.push('Replies need an address to go to.');
  if (delivery.at && new Date(delivery.at) <= now) problems.push('The time to send has passed.');
  // As far ahead as Resend takes one.
  if (delivery.at && new Date(delivery.at).getTime() > now.getTime() + 30 * 86_400_000) problems.push('Pick a time within 30 days.');
  return problems;
}
