import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAppIcons, appIcon, iconInPage, isKnownApp } from '../app-icons';

const DAY = 86_400_000;
let art: Buffer;
let asked: string[] = [];
let file: () => Response;
let page: () => Response;
const text = () => new Response('<html>', { headers: { 'content-type': 'text/html' } });

beforeEach(async () => {
  art ??= await sharp({ create: { width: 512, height: 512, channels: 3, background: '#d97757' } }).jpeg().toBuffer();
  asked = [];
  __resetAppIcons();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const image = () => new Response(new Uint8Array(art), { headers: { 'content-type': 'image/jpeg' } });
  file = image;
  page = text;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(url);
    if (url.endsWith('/apple-touch-icon.png')) return file();
    return url.includes('cdn.') ? image() : page();
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an app’s real icon', () => {
  it('comes from its own website, and is asked for once a day', async () => {
    const png = await appIcon('claude', 0);
    expect(await sharp(png!).metadata()).toMatchObject({ format: 'png', width: 192, height: 192 });
    await Promise.all([appIcon('claude', DAY - 1), appIcon('claude', DAY - 1)]);
    expect(asked).toEqual(['https://claude.ai/apple-touch-icon.png']);
  });

  it('is found through the page when it isn’t in the usual place', async () => {
    file = text;
    page = () => new Response('<link rel="apple-touch-icon" href="https://cdn.example/i.png?a=1&amp;b=2">');
    expect(await appIcon('chatgpt')).not.toBeNull();
    expect(asked.at(-1)).toBe('https://cdn.example/i.png?a=1&b=2');
  });

  it('picks the largest icon a page names', () => {
    const html = `<link rel="icon" href="/f.svg"><link href='/s.png' sizes="120x120" rel="apple-touch-icon"><link rel="apple-touch-icon" sizes="180x180" href="l.png"><link rel="apple-touch-icon" sizes="999x999" href="data:image/png;base64,x">`;
    expect(iconInPage(html, 'https://grok.com/')).toBe('https://grok.com/l.png');
    expect(iconInPage('<p>nothing</p>', 'https://grok.com/')).toBeNull();
  });

  it('keeps the old one when neither answers, and has none if there never was one', async () => {
    const first = await appIcon('claude', 0);
    file = text;
    expect(await appIcon('claude', DAY + 1)).toBe(first);
    expect(await appIcon('grok')).toBeNull();
  });

  it('knows only the apps on the list', () => {
    expect(isKnownApp('claude')).toBe(true);
    for (const other of ['app', 'evil', 'constructor', '../claude']) expect(isKnownApp(other)).toBe(false);
  });
});
