/**
 * The real icon of an app people connect to Harvous, from its App Store listing or its own website.
 *
 * Only the apps below, by their own addresses: nothing a caller sends decides what is fetched, and
 * an app that merely calls itself "Claude" gets no icon from here (src/utils/connector-app-name.ts
 * says who is who). Kept in memory for a day; an old one is better than none when a fetch fails.
 */
import type { ConnectorAppSlug } from '@/utils/connector-app-name';

const SOURCES: Record<Exclude<ConnectorAppSlug, 'app'>, { appStoreId: number; site: string }> = {
  claude: { appStoreId: 6473753684, site: 'https://claude.ai' },
  chatgpt: { appStoreId: 6448311069, site: 'https://chatgpt.com' },
  grok: { appStoreId: 6670324846, site: 'https://grok.com' },
  muse: { appStoreId: 6760173601, site: 'https://muse.ai' },
  cursor: { appStoreId: 6767085653, site: 'https://cursor.com' },
};
type Known = keyof typeof SOURCES;

const DAY_MS = 86_400_000;
const RETRY_MS = 10 * 60_000;
const MAX_BYTES = 2_000_000;
const SIZE = 192;

const kept = new Map<Known, { png: Buffer | null; until: number }>();
const fetching = new Map<Known, Promise<Buffer | null>>();

export const isKnownApp = (app: string): app is Known => Object.hasOwn(SOURCES, app);

async function picture(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`no picture at ${new URL(url).host}: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('picture too big');
  const { default: sharp } = await import('sharp');
  return sharp(bytes, { limitInputPixels: 4096 * 4096 }).resize(SIZE, SIZE, { fit: 'cover' }).png().toBuffer();
}

async function fromAppStore(id: number): Promise<Buffer> {
  const res = await fetch(`https://itunes.apple.com/lookup?id=${id}`, { signal: AbortSignal.timeout(6_000) });
  if (!res.ok) throw new Error(`App Store lookup: ${res.status}`);
  const { results } = (await res.json()) as { results?: { trackId?: number; artworkUrl512?: string }[] };
  const art = results?.find((app) => app.trackId === id)?.artworkUrl512;
  if (!art || !new URL(art).hostname.endsWith('.mzstatic.com')) throw new Error('App Store listing has no icon');
  return picture(art);
}

async function pull(app: Known, now: number): Promise<Buffer | null> {
  const { appStoreId, site } = SOURCES[app];
  const problems: string[] = [];
  for (const from of [() => fromAppStore(appStoreId), () => picture(`${site}/apple-touch-icon.png`)]) {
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
