/**
 * One email, from the blocks the admin wrote to the HTML and plain text that get sent. The same
 * function draws the preview and the real thing, so what was checked is what arrives.
 *
 * Email programs are old browsers: layout is tables, every style is inline, the faded header is one
 * flat picture (scripts/make-email-pictures.mjs), and nothing needs a web font. Any service that
 * takes HTML can send it. Look: Derek, 2027-01-01, canvas "Which email brings someone back?".
 */
import { emailPictureUrl } from '@/data/email-pictures';
import { emailTag, type EmailTagId, type EmailTagValues } from '@/data/email-tags';
import type { EmailDelivery } from '@/utils/email-delivery';

export type EmailMark = { type: string; attrs?: Record<string, unknown> };
export type EmailNode = { type: string; attrs?: Record<string, unknown>; content?: EmailNode[]; text?: string; marks?: EmailMark[] };

export type EmailContent = {
  subject: string;
  /** The gray line an inbox shows after the subject. */
  preview: string;
  /** An id from EMAIL_PICTURES. */
  picture: string;
  body: EmailNode;
};
export type EmailDraft = EmailContent & { delivery: EmailDelivery };

/** Turns a merge tag into words for one person, or into what the sending service fills in. */
export type EmailFill = (tag: EmailTagId, fallback: string) => string;
export const fillFor = (values: EmailTagValues): EmailFill => (tag, fallback) => values[tag] ?? fallback;
/**
 * For a mailing: each tag becomes a blank that Resend fills in as it sends, and `valuesFor` says what
 * goes in those blanks for one person. Every blank always gets words, the fallback when we don't
 * know, so nobody gets a value left over from an earlier mailing. Resend's docs allow blanks in the
 * email, not the subject.
 */
export function personalFills(body: EmailNode): { keys: string[]; fill: EmailFill; valuesFor: (values: EmailTagValues) => string[] } {
  const blanks: Array<[EmailTagId, string]> = [];
  const at = (tag: EmailTagId, fallback: string) => blanks.findIndex(([t, f]) => t === tag && f === fallback);
  const walk = (node: EmailNode) => {
    const [tag, fallback] = [node.attrs?.tag as EmailTagId, str(node.attrs?.fallback)];
    if (node.type === 'emailTag' && at(tag, fallback) < 0) blanks.push([tag, fallback]);
    node.content?.forEach(walk);
  };
  walk(body);
  const key = (i: number) => `fill_${i + 1}`;
  return {
    keys: blanks.map((_, i) => key(i)),
    fill: (tag, fallback) => `{{{contact.${key(at(tag, fallback))}|${fallback}}}}`,
    valuesFor: (values) => blanks.map(([tag, fallback]) => values[tag] ?? fallback),
  };
}

/** A mailing counts opens and button presses, as totals with no names. Nothing else gets this, tests and previews included. */
export type EmailCounting = { pixel: string; press: (n: number) => string };

/** Where each button goes, in order. A press is counted by its place in this list. */
export function emailPresses(node: EmailNode | null): string[] {
  if (!node) return [];
  const here = node.type === 'emailButton' ? emailLink(node.attrs?.href) : node.type === 'emailDiscover' ? discoverUrl(node.attrs?.slug) : null;
  return [...new Set([...(here ? [here] : []), ...(node.content ?? []).flatMap(emailPresses)])];
}

/** What every mailing must carry (the law, and Gmail's and Yahoo's rules). Nobody can write it out of an email. */
export type EmailFooter = { unsubscribeUrl: string; address: string };

const INK = '#1b1b19';
const SOFT = '#5d5c56';
const FONT = "system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TEXT = `margin:0;font-family:${FONT};font-size:17px;line-height:1.55;color:${INK}`;

const MAX_BODY = 60_000;
const INLINE = new Set(['text', 'hardBreak', 'emailTag']);
const BLOCKS = new Set(['paragraph', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'horizontalRule', 'emailButton', 'emailDiscover']);

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A web or mail address, or null. Adds https:// to a bare "harvous.com". */
export function emailLink(value: unknown): string | null {
  const raw = str(value).trim();
  if (!raw) return null;
  const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'mailto:') return parsed.href;
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.includes('.') ? parsed.href : null;
  } catch {
    return null;
  }
}

export const discoverUrl = (slug: unknown) => `https://harvous.com/discover/${encodeURIComponent(str(slug))}/`;

/** Keeps the blocks this file can draw and drops the rest, so a stored email is always one we can send. */
export function cleanEmailBody(body: unknown): EmailNode | null {
  if (!body || typeof body !== 'object' || JSON.stringify(body).length > MAX_BODY) return null;
  const clean = (nodes: unknown): EmailNode[] =>
    (Array.isArray(nodes) ? nodes : []).flatMap((node: EmailNode) => {
      if (node?.type === 'text' || node?.type === 'emailTag') {
        const marks = (Array.isArray(node.marks) ? node.marks : []).flatMap((m): EmailMark[] =>
          m?.type === 'bold' || m?.type === 'italic' ? [{ type: m.type }] : m?.type === 'link' && emailLink(m.attrs?.href) ? [{ type: 'link', attrs: { href: emailLink(m.attrs?.href) } }] : [],
        );
        if (node.type === 'emailTag') {
          const tag = emailTag(node.attrs?.tag);
          const fallback = str(node.attrs?.fallback).replace(/[<>{}|]/g, '').slice(0, 60);
          return tag ? [{ type: node.type, attrs: { tag: tag.id, fallback }, ...(marks.length ? { marks } : {}) }] : [];
        }
        return str(node.text) ? [{ type: 'text', text: str(node.text), ...(marks.length ? { marks } : {}) }] : [];
      }
      if (node?.type === 'hardBreak') return [{ type: 'hardBreak' }];
      if (!BLOCKS.has(node?.type)) return [];
      const a = node.attrs ?? {};
      if (node.type === 'emailButton') return [{ type: node.type, attrs: { label: str(a.label).slice(0, 60), href: str(a.href).trim().slice(0, 2000) } }];
      if (node.type === 'emailDiscover') return [{ type: node.type, attrs: { slug: str(a.slug).slice(0, 200), title: str(a.title).slice(0, 200), line: str(a.line).slice(0, 400) } }];
      if (node.type === 'horizontalRule') return [{ type: node.type }];
      return [{ type: node.type, content: clean(node.content) }];
    });
  const doc = body as EmailNode;
  return doc.type === 'doc' ? { type: 'doc', content: clean(doc.content).filter((n) => !INLINE.has(n.type) && n.type !== 'listItem') } : null;
}

/** What still has to be fixed before it can go out. Empty means ready. */
export function emailProblems(draft: EmailContent): string[] {
  const problems: string[] = [];
  if (!draft.subject.trim()) problems.push('Write a subject.');
  if (!emailText(draft.body, fillFor({})).trim()) problems.push('Write something in the email.');
  const walk = (node: EmailNode) => {
    if (node.type === 'emailButton') {
      const label = str(node.attrs?.label).trim();
      if (!label) problems.push('A button has no words on it.');
      if (!emailLink(node.attrs?.href)) problems.push(`The button${label ? ` “${label}”` : ''} needs a link.`);
    }
    if (node.type === 'emailTag' && !str(node.attrs?.fallback).trim()) problems.push(`“${emailTag(node.attrs?.tag)?.name}” needs words for people we don’t know it for.`);
    node.content?.forEach(walk);
  };
  walk(draft.body);
  return problems;
}

/** A piece of text, or a merge tag as its words. */
const words = (node: EmailNode, fill: EmailFill) => (node.type === 'emailTag' ? fill(node.attrs?.tag as EmailTagId, str(node.attrs?.fallback)) : str(node.text));

function inlineHtml(nodes: EmailNode[] = [], fill: EmailFill): string {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br>';
      let html = esc(words(node, fill));
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') html = `<strong style="font-weight:600">${html}</strong>`;
        if (mark.type === 'italic') html = `<em>${html}</em>`;
      }
      const href = emailLink(node.marks?.find((m) => m.type === 'link')?.attrs?.href);
      return href ? `<a href="${esc(href)}" style="color:#0063e6;text-decoration:underline">${html}</a>` : html;
    })
    .join('');
}

/** Blocks stack with a gap above each one but the first; padding, because Outlook drops margins. */
const stack = (html: string[], gap: number) => html.map((h, i) => `<div style="padding-top:${i ? gap : 0}px">${h}</div>`).join('\n');
const box = (html: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#f3f3f2" style="background:#f3f3f2;border-radius:12px;padding:20px 24px">${html}</td></tr></table>`;

function blockHtml(node: EmailNode, fill: EmailFill, press: (href: string) => string): string {
  const a = node.attrs ?? {};
  const inside = (nodes: EmailNode[] = []) => nodes.map((n) => blockHtml(n, fill, press));
  switch (node.type) {
    case 'paragraph':
      // An empty line somebody left on purpose stays a line.
      return `<p style="${TEXT}">${inlineHtml(node.content, fill) || '&nbsp;'}</p>`;
    case 'blockquote':
      return box(stack(inside(node.content), 8));
    case 'bulletList':
    case 'orderedList': {
      const tag = node.type === 'bulletList' ? 'ul' : 'ol';
      const items = (node.content ?? []).map((item) => `<li style="padding:0 0 6px">${inside(item.content).join('')}</li>`).join('');
      return `<${tag} style="${TEXT};padding:0 0 0 22px">${items}</${tag}>`;
    }
    case 'horizontalRule':
      return '<div style="border-top:1px solid #ecebe8;font-size:0;line-height:0">&nbsp;</div>';
    case 'emailButton': {
      const href = emailLink(a.href);
      // Outlook ignores the gradient and the rounded ends, and still draws a solid blue button.
      const face = 'display:inline-block;padding:13px 22px;border-radius:999px;background-color:#006eff;background-image:linear-gradient(171deg,#2bb5ff 7%,#006eff 93%);';
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#006eff" style="border-radius:999px"><a${href ? ` href="${esc(press(href))}"` : ''} style="${face}font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${esc(str(a.label))}</a></td></tr></table>`;
    }
    case 'emailDiscover': {
      const line = str(a.line) ? `<p style="${TEXT};color:${SOFT}">${esc(str(a.line))}</p>` : '';
      return box(stack([`<p style="${TEXT}">${esc(str(a.title))}</p>`, line, `<p style="${TEXT}"><a href="${esc(press(discoverUrl(a.slug)))}" style="color:#0063e6;text-decoration:underline">Open in Discover</a></p>`].filter(Boolean), 6));
    }
    default:
      return '';
  }
}

const inlineText = (nodes: EmailNode[] = [], fill: EmailFill): string =>
  nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '\n';
      const href = emailLink(node.marks?.find((m) => m.type === 'link')?.attrs?.href);
      return href ? `${words(node, fill)} (${href})` : words(node, fill);
    })
    .join('');

function emailText(node: EmailNode, fill: EmailFill): string {
  const a = node.attrs ?? {};
  const each = (nodes: EmailNode[] = []) => nodes.map((n) => emailText(n, fill));
  const inside = (sep: string) => each(node.content).filter(Boolean).join(sep);
  switch (node.type) {
    case 'doc':
      return inside('\n\n');
    case 'paragraph':
      return inlineText(node.content, fill);
    case 'blockquote':
      return inside('\n').replace(/^/gm, '> ');
    case 'bulletList':
      return (node.content ?? []).map((item) => `- ${each(item.content).join(' ')}`).join('\n');
    case 'orderedList':
      return (node.content ?? []).map((item, i) => `${i + 1}. ${each(item.content).join(' ')}`).join('\n');
    case 'emailButton':
      return `${str(a.label)}: ${emailLink(a.href) ?? ''}`;
    case 'emailDiscover':
      return [str(a.title), str(a.line), discoverUrl(a.slug)].filter(Boolean).join('\n');
    default:
      return '';
  }
}

export function renderEmail(draft: EmailContent, footer: EmailFooter, fill: EmailFill = fillFor({}), counting?: EmailCounting): { subject: string; html: string; text: string } {
  const presses = emailPresses(draft.body);
  const press = (href: string) => (counting ? counting.press(presses.indexOf(href)) : href);
  const why = 'You’re getting this because you joined Harvous or its newsletter.';
  const keep = 'If you have an account, it and your notes stay as they are.';
  // Blanks after the preview line stop an inbox from filling the space with the first words of the email.
  const hidden = `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${esc(draft.preview)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(draft.subject)}</title>
<style>
@media (max-width:620px){.out{padding:0 0 32px!important}.in{padding:20px 24px 0!important}.pic{border-radius:0!important}}
</style>
</head>
<body style="margin:0;padding:0;background:#ffffff">
${hidden}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff"><tr><td class="out" align="center" style="padding:24px 16px 32px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td><img class="pic" src="${esc(emailPictureUrl(draft.picture))}" alt="Harvous" width="600" style="display:block;width:100%;height:auto;border:0;border-radius:12px 12px 0 0"></td></tr>
<tr><td class="in" align="left" style="padding:20px 40px 0">
${stack((draft.body.content ?? []).map((n) => blockHtml(n, fill, press)), 18)}
<div style="padding-top:32px"><div style="border-top:1px solid #ecebe8;padding-top:20px;font-family:${FONT};font-size:13px;line-height:1.55;color:${SOFT}">${why} <a href="${esc(footer.unsubscribeUrl)}" style="color:#0063e6;text-decoration:underline">Unsubscribe</a>. ${keep}<br>${esc(footer.address)}</div></div>
${counting ? `<img src="${esc(counting.pixel)}" alt="" width="1" height="1" style="display:block;border:0">` : ''}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
  const text = [emailText(draft.body, fill), '--', `${why}\nUnsubscribe: ${footer.unsubscribeUrl}\n${keep}`, footer.address].join('\n\n');
  return { subject: draft.subject.trim(), html, text };
}
