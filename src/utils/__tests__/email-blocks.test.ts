import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMAIL_PICTURES } from '@/data/email-pictures';
import { EMAIL_STARTERS } from '@/data/email-starters';
import { cleanEmailBody, emailLink, emailProblems, renderEmail, type EmailNode } from '../email-blocks';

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
