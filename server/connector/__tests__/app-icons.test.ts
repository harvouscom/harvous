import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAppIcons, appIcon, isKnownApp } from '../app-icons';

const DAY = 86_400_000;
let art: Buffer;
let asked: string[] = [];
let store: () => Response;
let site: () => Response;

beforeEach(async () => {
  art ??= await sharp({ create: { width: 512, height: 512, channels: 3, background: '#d97757' } }).jpeg().toBuffer();
  asked = [];
  __resetAppIcons();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const image = () => new Response(new Uint8Array(art), { headers: { 'content-type': 'image/jpeg' } });
  store = () => Response.json({ results: [{ trackId: 6473753684, artworkUrl512: 'https://is1-ssl.mzstatic.com/a.jpg' }] });
  site = image;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(new URL(url).hostname);
    if (url.includes('itunes.apple.com')) return store();
    return url.includes('mzstatic') ? image() : site();
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an app’s real icon', () => {
  it('comes from its App Store listing, and is asked for once a day', async () => {
    const png = await appIcon('claude', 0);
    expect(await sharp(png!).metadata()).toMatchObject({ format: 'png', width: 192, height: 192 });
    await Promise.all([appIcon('claude', DAY - 1), appIcon('claude', DAY - 1)]);
    expect(asked).toEqual(['itunes.apple.com', 'is1-ssl.mzstatic.com']);
  });

  it('comes from the app’s website when the listing can’t say', async () => {
    store = () => Response.json({ results: [{ trackId: 1, artworkUrl512: 'https://evil.example/a.jpg' }] });
    expect(await appIcon('claude')).not.toBeNull();
    expect(asked).toEqual(['itunes.apple.com', 'claude.ai']);
  });

  it('keeps the old one when neither answers, and has none if there never was one', async () => {
    const first = await appIcon('claude', 0);
    store = site = () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    expect(await appIcon('claude', DAY + 1)).toBe(first);
    expect(await appIcon('grok')).toBeNull();
  });

  it('knows only the apps on the list', () => {
    expect(isKnownApp('claude')).toBe(true);
    for (const other of ['app', 'evil', 'constructor', '../claude']) expect(isKnownApp(other)).toBe(false);
  });
});
