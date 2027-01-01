/**
 * Details an email can fill in for each person. Each tag in an email carries the words to use when
 * we don't know. Only what somebody told us about themselves, or when they came by: never what they
 * wrote, because the values go to the service that sends the email.
 */
export type EmailTagId = 'first_name' | 'church' | 'joined' | 'away';
export type EmailTagValues = Partial<Record<EmailTagId, string>>;

export const EMAIL_TAGS: Array<{ id: EmailTagId; name: string; example: string; fallback: string }> = [
  { id: 'first_name', name: 'First name', example: 'Maya', fallback: 'there' },
  { id: 'church', name: 'Church name', example: 'Grace Chapel', fallback: 'your church' },
  { id: 'joined', name: 'Month joined', example: 'March 2026', fallback: 'the early days' },
  { id: 'away', name: 'Time away', example: 'three weeks', fallback: 'a while' },
];

export const emailTag = (id: unknown) => EMAIL_TAGS.find((tag) => tag.id === id);

const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];

/** "three weeks", "two months". Nothing for under a week: that isn't away. */
function timeAway(last: Date, now: Date): string | undefined {
  const days = Math.floor((now.getTime() - last.getTime()) / 86_400_000);
  if (days < 7) return undefined;
  if (days < 14) return 'a week';
  if (days < 30) return `${NUMBERS[Math.floor(days / 7)]} weeks`;
  if (days < 61) return 'a month';
  if (days < 365) return `${NUMBERS[Math.min(11, Math.floor(days / 30.5))]} months`;
  return 'over a year';
}

/** Nothing in a value may read as markup or as another tag. */
const plain = (value: string | null | undefined) => (value ?? '').replace(/[<>{}|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || undefined;

export function emailTagValues(
  person: { firstName: string | null; churchName: string | null; joinedAt: string | Date | null; lastActiveAt: string | Date | null },
  now = new Date(),
): EmailTagValues {
  const values: EmailTagValues = {
    first_name: plain(person.firstName),
    church: plain(person.churchName),
    joined: person.joinedAt ? new Date(person.joinedAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : undefined,
    away: person.lastActiveAt ? timeAway(new Date(person.lastActiveAt), now) : undefined,
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value));
}
