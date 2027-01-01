/**
 * The real icon of an app people connect to Harvous, from its own website.
 *
 * Not from the App Store: Apple allows that artwork only beside its "Download on the App Store" badge
 * (https://performance-partners.apple.com/search-api).
 *
 * Only the apps below, by their own addresses: nothing a caller sends decides what is fetched, and
 * an app that merely calls itself "Claude" gets no icon from here (src/utils/connector-app-name.ts
 * says who is who). Kept in memory for a day; an old one is better than none when a fetch fails.
 */
import type { ConnectorAppSlug } from '@/utils/connector-app-name';

const SITES: Record<Exclude<ConnectorAppSlug, 'app'>, string> = {
  claude: 'https://claude.ai',
  chatgpt: 'https://chatgpt.com',
  grok: 'https://grok.com',
  muse: 'https://muse.ai',
  cursor: 'https://cursor.com',
};
type Known = keyof typeof SITES;

const DAY_MS = 86_400_000;
const RETRY_MS = 10 * 60_000;
const MAX_BYTES = 2_000_000;
const SIZE = 192;

const kept = new Map<Known, { png: Buffer | null; until: number }>();
const fetching = new Map<Known, Promise<Buffer | null>>();

export const isKnownApp = (app: string): app is Known => Object.hasOwn(SITES, app);

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(6_000) });

async function picture(url: string): Promise<Buffer> {
  const res = await get(url);
  const kind = res.headers.get('content-type') ?? '';
  if (!res.ok || !/^image\/(png|jpeg|webp)\b/.test(kind)) throw new Error(`no picture at ${new URL(url).host}: ${res.status} ${kind}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('picture too big');
  const { default: sharp } = await import('sharp');
  return sharp(bytes, { limitInputPixels: 4096 * 4096 }).resize(SIZE, SIZE, { fit: 'cover' }).png().toBuffer();
}

/** The largest Home Screen icon a page names in its head. */
export function iconInPage(html: string, page: string): string | null {
  let best: { url: string; size: number } | null = null;
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const read = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
    const href = read('href')?.replaceAll('&amp;', '&');
    if (!href || !/^apple-touch-icon(-precomposed)?$/i.test(read('rel') ?? '') || !URL.canParse(href, page)) continue;
    const url = new URL(href, page);
    const size = Number.parseInt(read('sizes') ?? '', 10) || 180;
    if (url.protocol === 'https:' && (!best || size > best.size)) best = { url: url.href, size };
  }
  return best?.url ?? null;
}

async function namedInPage(site: string): Promise<Buffer> {
  const res = await get(site);
  const url = res.ok ? iconInPage((await res.text()).slice(0, MAX_BYTES), res.url || site) : null;
  if (!url) throw new Error(`no icon named at ${new URL(site).host}: ${res.status}`);
  return picture(url);
}

async function pull(app: Known, now: number): Promise<Buffer | null> {
  const site = SITES[app];
  const problems: string[] = [];
  for (const from of [() => picture(`${site}/apple-touch-icon.png`), () => namedInPage(site)]) {
    try {
      const png = await from();
      kept.set(app, { png, until: now + DAY_MS });
      return png;
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  console.warn(`[connector] no icon for ${app}: ${problems.join('; ')}`);
  const old = kept.get(app)?.png ?? null;
  kept.set(app, { png: old, until: now + RETRY_MS });
  return old;
}

export async function appIcon(app: Known, now = Date.now()): Promise<Buffer | null> {
  const have = kept.get(app);
  if (have && have.until > now) return have.png;
  let job = fetching.get(app);
  if (!job) {
    job = pull(app, now).finally(() => fetching.delete(app));
    fetching.set(app, job);
  }
  return job;
}

/** Test hook. */
export const __resetAppIcons = () => kept.clear();
