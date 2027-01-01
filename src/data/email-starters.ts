/** Emails to begin from, in Admin › Emails. Opening one makes a draft; these never change. */
import type { EmailContent, EmailNode } from '@/utils/email-blocks';

const p = (text: string): EmailNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const hey: EmailNode = {
  type: 'paragraph',
  content: [{ type: 'text', text: 'Hey ' }, { type: 'emailTag', attrs: { tag: 'first_name', fallback: 'there' } }, { type: 'text', text: ',' }],
};
const button = (label: string, href: string): EmailNode => ({ type: 'emailButton', attrs: { label, href } });
const quote = (...lines: string[]): EmailNode => ({ type: 'blockquote', content: lines.map(p) });
const doc = (...content: EmailNode[]): EmailNode => ({ type: 'doc', content });
const APP = 'https://app.harvous.com/';
const REPLY = 'And if something about Harvous got in the way, hit reply and tell me. It comes to me.';

export type EmailStarter = EmailContent & { id: string; name: string };

export const EMAIL_STARTERS: EmailStarter[] = [
  { id: 'blank', name: 'Blank', subject: '', preview: '', picture: '072', body: doc(p('')) },
  {
    id: 'letter',
    name: 'A short letter',
    subject: 'Your notes are still here',
    preview: 'And I’d love to know what got in the way',
    picture: '072',
    body: doc(
      hey,
      p('I make Harvous because I need help remembering what I read in the Bible. Some weeks I keep up with it. Some weeks I don’t.'),
      p('So if it’s been a while for you too, that’s okay. Everything you wrote is right where you left it.'),
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'If you’ve got five minutes, ' },
          { type: 'text', text: 'open your notes', marks: [{ type: 'link', attrs: { href: APP } }] },
          { type: 'text', text: ' and read the last thing you wrote. That’s it. That’s the whole idea.' },
        ],
      },
      p(REPLY),
      p('Derek'),
    ),
  },
  {
    id: 'last-note',
    name: 'Back to your last note',
    subject: 'Pick up where you left off',
    preview: 'Your last note is right where you left it',
    picture: '045',
    body: doc(
      hey,
      p('Your last note is right where you left it.'),
      quote('Open it, read it once, and add one line about where you are now. That’s enough to get going again.'),
      button('Open note', APP),
      p(REPLY),
      p('Derek'),
    ),
  },
  {
    id: 'passage',
    name: 'One passage',
    subject: 'Five minutes with Lamentations 3',
    preview: 'One short passage and one question',
    picture: '053',
    body: doc(
      hey,
      p('Here’s a short one to come back to.'),
      quote(
        'Because of the loving devotion of the LORD we are not consumed, for His mercies never fail. They are new every morning; great is Your faithfulness!',
        'Lamentations 3:22–23, BSB',
      ),
      p('What does “new every morning” look like this week? Write one line. It’ll be there when you need it.'),
      button('Write a note', APP),
      p('Derek'),
    ),
  },
];
