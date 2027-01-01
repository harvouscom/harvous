/**
 * Makes the header pictures for emails: each of harvous.com's backgrounds, faded into white with the
 * app icon on it, as one flat picture. Email programs can't layer or fade pictures themselves.
 *
 *   node scripts/make-email-pictures.mjs ../harvous.com/public/images/auth-hero
 */
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

const from = process.argv[2];
if (!from) throw new Error('Say where harvous.com’s backgrounds are.');
const ids = [...readFileSync('src/data/email-pictures.ts', 'utf8').matchAll(/id: '(\d+)'/g)].map((m) => m[1]);
const [W, H, ICON] = [1200, 520, 176]; // Twice the size it is shown at.
const at = { left: (W - ICON) / 2, top: (H - ICON) / 2 + 10 };

const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`);
const stops = Array.from({ length: 21 }, (_, i) => {
  const t = i / 20;
  return `<stop offset="${30 + t * 68}%" stop-color="#fff" stop-opacity="${(t * t * (3 - 2 * t)).toFixed(3)}"/>`;
}).join('');
const fade = svg(`<defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1">${stops}</linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`);
const shadow = await sharp(svg(`<rect x="${at.left}" y="${at.top + 5}" width="${ICON}" height="${ICON}" rx="58" fill="#000" fill-opacity=".25"/>`)).blur(14).png().toBuffer();
const round = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="58"/></svg>`);
const icon = await sharp('public/images/icons/icon-512.png').resize(ICON).composite([{ input: round, blend: 'dest-in' }]).png().toBuffer();

mkdirSync('public/images/email', { recursive: true });
for (const id of ids) {
  await sharp(`${from}/ai_bg_${id}.webp`)
    .resize(W, H, { fit: 'cover' })
    .composite([{ input: fade }, { input: shadow }, { input: icon, ...at }])
    .flatten({ background: '#fff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(`public/images/email/${id}.jpg`);
}
console.log(`${ids.length} pictures in public/images/email`);
