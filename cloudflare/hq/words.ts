/**
 * Words moving between Slack and email. Slack writes with its own marks (*bold*, _italics_,
 * <https://…|a link>, and &amp; &lt; &gt; for the three it escapes). An email goes out with an
 * HTML part, where links and bold work, and a plain part beside it.
 */

/** Text a person typed, safe for Slack: no @channel, no forged links. */
export const plain = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const unplain = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const attr = (text: string) => plain(text).replace(/"/g, '&quot;');

/** Slack's marks as an email's plain text: links as "label (address)", no mentions. */
export function emailText(slack: string): string {
  return unplain(
    slack
      .replace(/<mailto:[^|>]+\|([^>]+)>/gi, '$1')
      .replace(/<mailto:([^>]+)>/gi, '$1')
      .replace(/<(https?:[^|>]+)\|([^>]+)>/gi, (_, url, label) => (label === url ? url : `${label} (${url})`))
      .replace(/<(https?:[^>]+)>/gi, '$1')
      .replace(/<[@#!][^>]*>/g, ''),
  ).trim();
}

const P = 'margin:0 0 1em';
const PRE = `${P};padding:8px 12px;background:#f5f5f5;border-radius:6px;white-space:pre-wrap`;

/** Slack's marks as an email's HTML. */
export function emailHtml(slack: string): string {
  const links: string[] = [];
  const text = slack
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/<((?:https?|mailto):[^|>\s]+)(?:\|([^>]*))?>/gi, (_, raw: string, label?: string) => {
      const url = unplain(raw);
      links.push(`<a href="${attr(url)}">${label ? label : plain(url.replace(/^mailto:/i, ''))}</a>`);
      return `\uE000${links.length - 1}\uE001`;
    })
    .replace(/<[@#!][^>]*>/g, '')
    // Anything that still looks like a tag isn't one Slack made.
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const html: string[] = [];
  let run: { kind: 'p' | 'ul' | 'ol' | 'quote'; lines: string[] } | null = null;
  let code: string[] | null = null;

  const flush = () => {
    if (!run) return;
    const lines = run.lines.map(inlineHtml);
    if (run.kind === 'p') html.push(`<p style="${P}">${lines.join('<br>')}</p>`);
    else if (run.kind === 'quote') html.push(`<blockquote style="${P};padding-left:1.5em;color:#525252">${lines.join('<br>')}</blockquote>`);
    else html.push(`<${run.kind} style="${P};padding-left:1.5em">${lines.map((l) => `<li>${l}</li>`).join('')}</${run.kind}>`);
    run = null;
  };
  const add = (kind: 'p' | 'ul' | 'ol' | 'quote', line: string) => {
    if (run?.kind !== kind) flush();
    run ??= { kind, lines: [] };
    run.lines.push(line);
  };
  const endCode = () => {
    html.push(`<pre style="${PRE}"><code>${code!.join('\n')}</code></pre>`);
    code = null;
  };

  for (const line of text.split('\n')) {
    if (code) {
      if (line.trimEnd().endsWith('```')) {
        const last = line.trimEnd().slice(0, -3);
        if (last) code.push(last);
        endCode();
      } else code.push(line);
      continue;
    }
    if (line.trim().startsWith('```')) {
      flush();
      const rest = line.trim().slice(3);
      code = [];
      if (rest.endsWith('```')) {
        code.push(rest.slice(0, -3));
        endCode();
      } else if (rest) code.push(rest);
      continue;
    }
    const quote = line.match(/^&gt;\s?(.*)$/);
    const bullet = line.match(/^\s*[•◦▪\-*]\s+(.*)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (quote) add('quote', quote[1]);
    else if (bullet) add('ul', bullet[1]);
    else if (number) add('ol', number[1]);
    else if (!line.trim()) flush();
    else add('p', line);
  }
  if (code) endCode();
  flush();

  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">${html
    .join('\n')
    .replace(/\uE000(\d+)\uE001/g, (_, i) => links[Number(i)] ?? '')}</div>`;
}

function inlineHtml(line: string): string {
  let out = line.replace(/(?<![\w`])`([^`\n]+)`(?![\w`])/g, '<code style="background:#f5f5f5;border-radius:4px;padding:0 4px">$1</code>');
  for (const [mark, tag] of [['\\*', 'strong'], ['_', 'em'], ['~', 's']]) {
    out = out.replace(new RegExp(`(?<![\\w${mark}])${mark}(?=\\S)([^\\n]*?\\S)${mark}(?![\\w${mark}])`, 'g'), `<${tag}>$1</${tag}>`);
  }
  return out;
}

/** What somebody wrote in a form's rich text box, in Slack's marks. */
export function fromRichText(rich: any): string {
  const parts = (rich?.elements ?? []).map((block: any) => {
    const items: any[] = block.elements ?? [];
    switch (block.type) {
      case 'rich_text_section':
        return inline(items);
      case 'rich_text_quote':
        return inline(items).replace(/^/gm, '&gt; ');
      case 'rich_text_preformatted':
        return `\`\`\`\n${inline(items, false)}\n\`\`\``;
      case 'rich_text_list':
        return items
          .map((item, i) => `${'    '.repeat(block.indent ?? 0)}${block.style === 'ordered' ? `${(block.offset ?? 0) + i + 1}. ` : '• '}${inline(item.elements ?? [])}`)
          .join('\n');
      default:
        return '';
    }
  });
  return parts
    .map((p: string) => p.replace(/\n+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function inline(elements: any[], styled = true): string {
  return elements
    .map((el) => {
      switch (el.type) {
        case 'text':
          return styled ? style(plain(el.text ?? ''), el.style ?? {}) : plain(el.text ?? '');
        case 'link': {
          const url = String(el.url ?? '');
          if (!/^(https?|mailto):/i.test(url)) return plain(el.text || url);
          const safe = url.replace(/[|<> ]/g, (c) => encodeURIComponent(c));
          return el.text ? `<${safe}|${plain(String(el.text).replace(/\|/g, '¦'))}>` : `<${safe}>`;
        }
        case 'emoji':
          return el.unicode ? String.fromCodePoint(...String(el.unicode).split('-').map((c) => parseInt(c, 16))) : `:${el.name}:`;
        default:
          return '';
      }
    })
    .join('');
}

function style(text: string, marks: Record<string, boolean>): string {
  // Slack's marks don't hold across spaces at their ends.
  const [, before, words, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  if (!words) return text;
  let out = words;
  for (const [name, mark] of [['code', '`'], ['bold', '*'], ['italic', '_'], ['strike', '~']]) if (marks[name]) out = mark + out + mark;
  return before + out + after;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', bull: '•', copy: '©' };
const decode = (html: string) =>
  html.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
const strip = (html: string) => html.replace(/<[^>]*>/g, '');

/** An email's HTML as words, keeping where its links went. */
export function fromHtml(html: string): string {
  return decode(
    strip(
      html
        .replace(/<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (_, _q, url: string, inner: string) => {
          const label = oneLine(strip(inner));
          const shown = url.trim().replace(/^mailto:/i, '');
          if (!/^(https?|mailto):/i.test(url.trim())) return inner;
          return !label || label === shown || label === url ? shown : `${label} (${shown})`;
        })
        .replace(/\s*\n\s*/g, ' ')
        .replace(/<li\b[^>]*>/gi, '• ')
        .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|blockquote)>/gi, '\n'),
    ),
  )
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A message's words, without the earlier messages a reply quotes below them. */
export function withoutQuoted(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n[ \t]*(?:On [^\n]{0,200}(?:\n[^\n]{0,200})?wrote:|-{2,} ?Original Message ?-{2,}|From: [^\n]+\nSent: )/i)[0]
    .replace(/(\n>[^\n]*)+\s*$/, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
