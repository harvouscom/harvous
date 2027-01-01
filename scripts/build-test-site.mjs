/**
 * Builds the app for the private Harvous 4 test site into dist-test-site (docs/TEST_SITE.md).
 *
 * Starts from no settings at all, so nothing from a live build or a local .env can end up in it.
 */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const HOST = 'next.harvous.com';
const path = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));

for (const name of Object.keys(process.env)) {
  if (name.startsWith('VITE_') || name.startsWith('PUBLIC_')) delete process.env[name];
}
Object.assign(process.env, {
  VITE_BETTER_AUTH: 'on',
  VITE_HARVOUS_4: 'on',
  VITE_REALTIME_ORIGIN: `wss://${HOST}`,
  // The app won't start without a value. There is no Clerk here, and this isn't a key.
  VITE_CLERK_PUBLISHABLE_KEY: 'none',
});
await build({ configFile: path('vite.config.ts'), envDir: false, build: { outDir: path('dist-test-site'), emptyOutDir: true } });

async function change(file, pairs) {
  let text = await readFile(path(`dist-test-site/${file}`), 'utf8');
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${file} no longer has: ${from}`);
    text = text.replaceAll(from, to);
  }
  await writeFile(path(`dist-test-site/${file}`), text);
}

for (const name of ['_headers', '_redirects', '.assetsignore']) await copyFile(path(`cloudflare/${name}`), path(`dist-test-site/${name}`));
await change('_headers', [['wss://app.harvous.com', `wss://${HOST}`]]);

/*
 * A visit lasts a month. After that Access answers every request with its own sign-in page, which
 * an installed app opening from its saved copy would only see as "no connection". So the app asks
 * once as it opens, and goes back to the door when it is turned away.
 */
const backToTheDoor = `<script>fetch('/build-id.json',{redirect:'manual',cache:'no-store'}).then(function(r){if(r.type==='opaqueredirect')location.replace('/door')}).catch(function(){})</script>`;
await change('index.html', [
  // Fetched without cookies otherwise, and the door would refuse it.
  ['<link rel="manifest" href="/manifest.json"', '<link rel="manifest" crossorigin="use-credentials" href="/manifest.json"'],
  ['<head>', `<head>${backToTheDoor}<meta name="robots" content="noindex, nofollow">`],
]);

const manifest = JSON.parse(await readFile(path('dist-test-site/manifest.json'), 'utf8'));
Object.assign(manifest, { name: 'Harvous 4 (test)', short_name: 'Harvous 4', description: 'The private Harvous 4 test site' });
// A test copy must never offer to open live Harvous links.
delete manifest.url_handlers;
delete manifest.handle_links;
await writeFile(path('dist-test-site/manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
