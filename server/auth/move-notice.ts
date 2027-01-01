/**
 * Telling members that sign-in is leaving Clerk: the words, and who gets them. Derek chose telling
 * over asking, 30 days before and 30 days after (2027-01-01). docs/CLERK_EXIT.md has the order.
 *
 * This is about somebody's account, not news, so it goes to people who unsubscribed from mailings
 * too. Keep anything about what's new in Harvous out of it: that would make it marketing.
 */
import { plainEmail, type EmailBlock } from '../utils/plain-email';
import { verifiedEmails, type ClerkPerson } from './clerk-people';

/** Between the notice and the move, and again between the move and deleting Clerk's copy. */
export const NOTICE_DAYS = 30;
const DAY_MS = 86_400_000;

const startOf = (day: string) => {
  const at = Date.parse(`${day}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) throw new Error(`Not a date: ${day}. Write it as 2027-03-01.`);
  return at;
};
const label = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const daysUntil = (day: string, now = Date.now()) => Math.floor((startOf(day) - now) / DAY_MS);

export type NoticeKind = 'members' | 'parents';
export type Notice = { subject: string; text: string; html: string };

export function moveNotice(kind: NoticeKind, movesOn: string, firstName?: string | null): Notice {
  const on = label(startOf(movesOn));
  const gone = label(startOf(movesOn) + NOTICE_DAYS * DAY_MS);
  const hello: EmailBlock = { p: firstName?.trim() ? `Hi ${firstName.trim()},` : 'Hi,' };
  if (kind === 'parents') {
    return {
      subject: 'Your child’s notebook and our sign-in change',
      ...plainEmail([
        hello,
        { p: `On ${on}, Harvous starts handling your sign-in itself, instead of a company called Clerk. This is about your account, not your child’s. Clerk never had anything about your child.` },
        { p: 'Your child’s notebook keeps working, and they open it the same way. We’re not collecting anything new from your child or sharing it with anyone new.' },
        { p: 'Our children’s privacy policy no longer lists Clerk from that date: https://harvous.com/privacy/children/' },
        { p: 'You can see, export or delete the notebook any time in My Family.' },
        { p: 'Questions? Just reply. I read every one.' },
        { p: 'Derek\nHarvous' },
      ]),
    };
  }
  return {
    subject: `How you sign in to Harvous is changing on ${on}`,
    ...plainEmail([
      hello,
      { p: `On ${on}, Harvous will start handling sign-in itself. Today a company called Clerk does it for us.` },
      { p: 'You don’t need to do anything. Your account moves over by itself, and your notes stay right where they are.' },
      { p: 'What changes for you:' },
      { list: [
        'The first time you sign in after that, we’ll email you a code.',
        'Then you can keep using codes, or set up a password or a passkey.',
        'If you have a password today, it won’t carry over.',
        'If you connected Claude, ChatGPT or another app, it may ask you to connect again.',
      ] },
      { p: `What happens to your information: your name, email addresses, photo and sign-in details move from Clerk to Harvous. On ${gone}, we delete Clerk’s copy and close our account there. Any copies Clerk still holds are deleted within 90 days after that.` },
      { p: 'Is this still a good email for you? It’s how you’ll sign in. You can change it in Settings › Account.' },
      { p: 'If you’d rather not come along, you can export your notes and delete your account any time in Settings › My Notes.' },
      { p: `Our updated privacy policy starts on ${on}: https://harvous.com/privacy/` },
      { p: 'Questions? Just reply. I read every one.' },
      { p: 'Derek\nHarvous' },
    ]),
  };
}

export type NoticePlan = {
  send: Array<{ email: string; firstName: string | null }>;
  /** No address they ever confirmed. They are also the ones the move itself would skip. */
  unconfirmed: string[];
  /** Our mail to this address has bounced before. Each needs reaching another way. */
  bounced: string[];
};

/** One email per person, to their main address. Sorting out the people it can't reach is the point of a count. */
export function planNotice(people: readonly ClerkPerson[], bouncedEmails: ReadonlySet<string>, only?: ReadonlySet<string>): NoticePlan {
  const plan: NoticePlan = { send: [], unconfirmed: [], bounced: [] };
  const seen = new Set<string>();
  for (const person of people) {
    if (only && !only.has(person.id)) continue;
    const [email] = verifiedEmails(person);
    if (!email) plan.unconfirmed.push(person.id);
    else if (bouncedEmails.has(email)) plan.bounced.push(person.id);
    else if (!seen.has(email)) {
      seen.add(email);
      plan.send.push({ email, firstName: person.first_name?.trim() || null });
    }
  }
  return plan;
}
