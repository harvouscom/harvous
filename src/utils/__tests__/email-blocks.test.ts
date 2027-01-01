import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMAIL_PICTURES } from '@/data/email-pictures';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { emailTagValues } from '@/data/email-tags';
import { cleanEmailBody, emailLink, emailProblems, emailPresses, fillFor, personalFills, renderEmail, type EmailNode } from '../email-blocks';
import { cleanDelivery, DEFAULT_DELIVERY, deliveryProblems } from '../email-delivery';

const p = (text: string, marks?: EmailNode['marks']): EmailNode => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const doc = (...content: EmailNode[]): EmailNode => ({ type: 'doc', content });
const draft = (body: EmailNode) => ({ subject: 'Hello', preview: 'A line', picture: EMAIL_PICTURES[0].id, body });
const footer = { unsubscribeUrl: 'https://harvous.com/u?a=1&b=2', address: '1 Main St' };

describe('renderEmail', () => {
  it('always carries the unsubscribe link and the mailing address, in both forms', () => {
    const out = renderEmail(draft(doc()), footer);
    expect(out.html).toContain('href="https://harvous.com/u?a=1&amp;b=2"');
    expect(out.html).toContain('1 Main St');
    expect(out.text).toContain('Unsubscribe: https://harvous.com/u?a=1&b=2');
    expect(out.text).toContain('1 Main St');
  });

  it('leaves the placeholder Resend fills in for each person alone', () => {
    const out = renderEmail(draft(doc()), { ...footer, unsubscribeUrl: '{{{RESEND_UNSUBSCRIBE_URL}}}' });
    expect(out.html).toContain('href="{{{RESEND_UNSUBSCRIBE_URL}}}"');
    expect(out.text).toContain('{{{RESEND_UNSUBSCRIBE_URL}}}');
  });

  it('draws every block, and writes each one as plain text', () => {
    const out = renderEmail(
      draft(
        doc(
          p('Bold', [{ type: 'bold' }]),
          p('site', [{ type: 'link', attrs: { href: 'harvous.com' } }]),
          { type: 'blockquote', content: [p('Great is your faithfulness'), p('Lamentations 3:23')] },
          { type: 'bulletList', content: [{ type: 'listItem', content: [p('one')] }] },
          { type: 'orderedList', content: [{ type: 'listItem', content: [p('first')] }] },
          { type: 'horizontalRule' },
          { type: 'emailButton', attrs: { label: 'Open note', href: 'app.harvous.com' } },
          { type: 'emailDiscover', attrs: { slug: 'psalms', title: 'Psalms', line: 'An overview' } },
        ),
      ),
      footer,
    );
    for (const part of ['<strong', 'href="https://harvous.com/"', 'bgcolor="#f3f3f2"', '<ul', '<ol', 'border-top:1px', 'href="https://app.harvous.com/"', 'https://harvous.com/discover/psalms/']) expect(out.html).toContain(part);
    for (const part of ['site (https://harvous.com/)', '> Great is your faithfulness\n> Lamentations 3:23', '- one', '1. first', 'Open note: https://app.harvous.com/', 'Psalms\nAn overview\nhttps://harvous.com/discover/psalms/']) expect(out.text).toContain(part);
  });

  it('never lets words become markup', () => {
    const nasty = '"><script>alert(1)</script>';
    const out = renderEmail(
      { ...draft(doc(p(nasty), { type: 'emailButton', attrs: { label: nasty, href: 'javascript:alert(1)' } }, { type: 'emailDiscover', attrs: { slug: nasty, title: nasty, line: nasty } })), subject: nasty, preview: nasty },
      { unsubscribeUrl: 'https://x.co', address: nasty },
    );
    expect(out.html).not.toMatch(/<script|javascript:/i);
  });
});

describe('counting', () => {
  const body = doc(
    { type: 'emailButton', attrs: { label: 'Open', href: 'app.harvous.com/a' } },
    { type: 'emailDiscover', attrs: { slug: 'psalms', title: 'Psalms', line: '' } },
    p('site', [{ type: 'link', attrs: { href: 'harvous.com/plain' } }]),
  );

  it('is only in a mailing, never in a test or a preview', () => {
    const plain = renderEmail(draft(body), footer);
    expect(plain.html).not.toContain('/api/e/');
    const out = renderEmail(draft(body), footer, fillFor({}), { pixel: 'https://x.co/api/e/1/o.gif', press: (n) => `https://x.co/api/e/1/${n}` });
    expect(out.html).toContain('src="https://x.co/api/e/1/o.gif"');
    expect(emailPresses(body)).toEqual(['https://app.harvous.com/a', 'https://harvous.com/discover/psalms/']);
    for (const n of [0, 1]) expect(out.html).toContain(`href="https://x.co/api/e/1/${n}"`);
    expect(out.html).toContain('href="https://harvous.com/plain"');
    expect(out.text).not.toContain('/api/e/');
  });
});

describe('emailLink', () => {
  it.each([
    ['harvous.com', 'https://harvous.com/'],
    ['mailto:hi@harvous.com', 'mailto:hi@harvous.com'],
    ['javascript:alert(1)', null],
    ['data:text/html,x', null],
    ['not a link', null],
    ['', null],
  ])('%s', (value, out) => expect(emailLink(value)).toBe(out));
});

describe('cleanEmailBody', () => {
  it('drops what an email can’t draw and keeps the rest', () => {
    const body = doc(p('Hi', [{ type: 'bold' }, { type: 'code' }, { type: 'link', attrs: { href: 'javascript:1' } }]), { type: 'image', attrs: { src: 'x' } }, { type: 'text', text: 'loose' });
    expect(cleanEmailBody(body)).toEqual(doc(p('Hi', [{ type: 'bold' }])));
  });
  it.each([null, 'x', { type: 'paragraph' }, doc(p('x'.repeat(70_000)))])('refuses a wrong shape', (body) => expect(cleanEmailBody(body)).toBeNull());
  it('survives broken nodes', () => expect(cleanEmailBody({ type: 'doc', content: [null, 3, { type: 'paragraph', content: [null, { type: 'text', marks: [null] }] }] })).toEqual(doc({ type: 'paragraph', content: [] })));
});

describe('emailProblems', () => {
  it('names an empty email and a button that goes nowhere', () => {
    expect(emailProblems({ ...draft(doc({ type: 'paragraph' })), subject: ' ' })).toHaveLength(2);
    expect(emailProblems(draft(doc(p('Hi'), { type: 'emailButton', attrs: { label: 'Go', href: '' } })))).toEqual(['The button “Go” needs a link.']);
    expect(emailProblems(draft(doc(p('Hi'))))).toEqual([]);
  });
});

it('every starter is already clean, and every header picture exists', () => {
  for (const starter of EMAIL_STARTERS) {
    expect(cleanEmailBody(starter.body)).toEqual(starter.body);
    expect(EMAIL_PICTURES.map((x) => x.id)).toContain(starter.picture);
  }
  for (const { id } of EMAIL_PICTURES) expect(existsSync(`public/images/email/${id}.jpg`)).toBe(true);
});

describe('merge tags', () => {
  const tag = (id: string, fallback: string): EmailNode => ({ type: 'emailTag', attrs: { tag: id, fallback } });
  const body = doc({ type: 'paragraph', content: [{ type: 'text', text: 'Hey ' }, tag('first_name', 'there'), { type: 'text', text: ', it’s been ' }, tag('away', 'a while')] });

  it('fills in one person, and falls back where we don’t know', () => {
    const out = renderEmail(draft(body), footer, fillFor({ first_name: 'Maya' }));
    expect(out.html).toContain('Hey Maya, it’s been a while');
    expect(out.text).toContain('Hey Maya, it’s been a while');
    expect(renderEmail(draft(body), footer).text).toContain('Hey there, it’s been a while');
  });

  it('can leave the filling in to Resend', () => {
    const { keys, fill, valuesFor } = personalFills(body);
    const out = renderEmail(draft(body), footer, fill);
    for (const form of [out.html, out.text]) expect(form).toContain('Hey {{{contact.fill_1|there}}}, it’s been {{{contact.fill_2|a while}}}');
    expect(keys).toEqual(['fill_1', 'fill_2']);
    // Never blank: a blank could leave somebody with the words from an earlier mailing.
    expect(valuesFor({ away: 'two months' })).toEqual(['there', 'two months']);
  });

  it('gives the same tag with different words its own blank', () => {
    const { keys, valuesFor } = personalFills(doc({ type: 'paragraph', content: [tag('church', 'your church'), tag('church', 'church'), tag('church', 'your church')] }));
    expect(keys).toHaveLength(2);
    expect(valuesFor({})).toEqual(['your church', 'church']);
  });

  it('keeps known tags only, and no way out of the notation', () => {
    expect(cleanEmailBody(doc({ type: 'paragraph', content: [tag('email', 'x'), tag('church', 'a}}}<b>|b')] }))).toEqual(doc({ type: 'paragraph', content: [tag('church', 'abb')] }));
    expect(emailProblems(draft(doc({ type: 'paragraph', content: [tag('church', ' '), { type: 'text', text: 'Hi' }] })))).toHaveLength(1);
  });

  it('makes values from what somebody told us, as plain words', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const person = { firstName: ' <b>Ana</b> ', churchName: null, joinedAt: '2026-03-01T00:00:00Z', lastActiveAt: ago(22) };
    expect(emailTagValues(person, now)).toEqual({ first_name: 'bAna/b', joined: 'March 2026', away: 'three weeks' });
    const away = (days: number) => emailTagValues({ ...person, lastActiveAt: ago(days) }, now).away;
    expect([2, 7, 14, 29, 30, 61, 364, 365].map(away)).toEqual([undefined, 'a week', 'two weeks', 'four weeks', 'a month', 'two months', 'eleven months', 'over a year']);
  });
});

describe('delivery', () => {
  it('fills in the usual settings, and drops what it doesn’t know', () => {
    expect(cleanDelivery(undefined)).toEqual(DEFAULT_DELIVERY);
    expect(cleanDelivery({ who: 'all', lastVisit: '5', at: 'soon', fromName: 'A\r\nBcc: x', extra: 1 })).toEqual({ ...DEFAULT_DELIVERY, fromName: 'A Bcc: x' });
  });
  it('asks about last visits only where there are any', () => {
    expect(cleanDelivery({ who: 'members', lastVisit: '30' }).lastVisit).toBe('30');
    expect(cleanDelivery({ who: 'email-only', lastVisit: '30' }).lastVisit).toBe('any');
  });
  it('names what would stop it going out', () => {
    expect(deliveryProblems(DEFAULT_DELIVERY)).toEqual([]);
    expect(deliveryProblems({ ...DEFAULT_DELIVERY, fromName: ' ', replyTo: 'derek', at: '2020-01-01T00:00:00.000Z' })).toHaveLength(3);
  });
});
