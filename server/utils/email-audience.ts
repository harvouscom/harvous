/** Who an email reaches. The one rule for it: the count in Review and the sender both ask here. */
import { EmailContacts, FamilyMembers, UserMetadata, and, eq, isNotNull, isNull, lt, sql, type SQL } from '../db';
import type { EmailDelivery } from '@/utils/email-delivery';

export const isChild = sql`exists (select 1 from ${FamilyMembers} where ${FamilyMembers.userId} = ${EmailContacts.userId} and ${FamilyMembers.role} = 'child')`;
export const mayBeEmailed = and(eq(EmailContacts.status, 'subscribed'), sql`not ${isChild}`)!;
/** What the merge tags are made from. */
export const tagFacts = { firstName: EmailContacts.firstName, churchName: UserMetadata.churchName, joinedAt: UserMetadata.createdAt, lastActiveAt: UserMetadata.lastActiveAt };

const hasTag = (tag: string) => sql`${EmailContacts.tags} @> ${JSON.stringify([tag])}::jsonb`;

/** Somebody who can't be emailed is out whatever the settings say. Needs UserMetadata joined. */
export function reaches(d: EmailDelivery, now = new Date()): SQL {
  const quiet = (days: number) => lt(UserMetadata.lastActiveAt, new Date(now.getTime() - days * 86_400_000));
  return and(
    mayBeEmailed,
    d.who === 'members' ? isNotNull(EmailContacts.userId) : d.who === 'email-only' ? isNull(EmailContacts.userId) : undefined,
    d.lastVisit === 'none' ? isNull(UserMetadata.lastActiveAt) : d.lastVisit === 'any' ? undefined : quiet(Number(d.lastVisit)),
    d.withTag ? hasTag(d.withTag) : undefined,
    d.withoutTag ? sql`not ${hasTag(d.withoutTag)}` : undefined,
  )!;
}
