/**
 * A plain letter from Harvous: the app icon, then words. For notices about somebody's account, which
 * should read like a person wrote them. Written once as a list of paragraphs and rendered twice, so
 * the text and HTML parts can't drift apart.
 */
export type EmailBlock = { p: string } | { list: string[] } | { steps: string[] };

/** The app icon at the top of the HTML email. 96px, shown at 48 for sharp retina rendering. Served by harvous.com. */
export const APP_ICON_URL = 'https://harvous.com/images/harvous-2-icon-sm.png';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const linkify = (value: string) => escapeHtml(value).replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);

export function plainEmail(blocks: readonly EmailBlock[]): { text: string; html: string } {
  const text = blocks.map((b) => 'p' in b ? b.p
    : 'list' in b ? b.list.map((l) => `- ${l}`).join('\n')
    : b.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')).join('\n\n') + '\n';
  const html = [
    '<!doctype html><html><body style="font-family: -apple-system, system-ui, sans-serif; font-size: 16px; line-height: 1.5; color: #1a1a1a; max-width: 560px;">',
    // Linked, not attached, so it's never a stray attachment; alt text stands in when images are off.
    `<img src="${APP_ICON_URL}" width="48" height="48" alt="Harvous" style="display: block; border: 0; border-radius: 11px; margin: 0 0 16px;">`,
    ...blocks.map((b) => 'p' in b ? `<p>${linkify(b.p).replace(/\n/g, '<br>')}</p>`
      : 'list' in b ? `<ul>${b.list.map((l) => `<li>${linkify(l)}</li>`).join('')}</ul>`
      : `<ol>${b.steps.map((s) => `<li>${linkify(s)}</li>`).join('')}</ol>`),
    '</body></html>'
  ].join('\n');
  return { text, html };
}
