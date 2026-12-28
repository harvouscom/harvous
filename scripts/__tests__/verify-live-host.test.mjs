/**
 * The post-deploy check once failed every deploy for two months because Cloudflare challenged
 * the runner. These pin both halves of the fix: a challenge moves the check to the Worker's own
 * address, and nothing else does — a bad build still fails, wherever it is read from.
 */
import { spawnSync } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../verify-live-host.sh');
const LIVE_KEY = `pk_live_${'a'.repeat(24)}`;
const TEST_KEY = `pk_test_${'a'.repeat(24)}`;
const BUNDLE = 'assets/index-NEW.js';
const CHALLENGE = { status: 403, headers: 'cf-mitigated: challenge' };

const good = {
  '/': { body: `<script src="/${BUNDLE}"></script>` },
  [`/${BUNDLE}`]: { body: `key="${LIVE_KEY}"` },
  '/sw.js': { body: "const CACHE_NAME = 'harvous-cache-1.0.0-12345678';" },
};
const challenged = { '/': CHALLENGE, [`/${BUNDLE}`]: CHALLENGE, '/sw.js': CHALLENGE };

let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-live-'));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist/index.html'), good['/'].body);
  writeFileSync(join(dir, 'bin/dig'), '#!/bin/sh\nexit 0\n');
  // Stands in for curl: answers from responses.json, with the flags the script uses.
  writeFileSync(
    join(dir, 'bin/curl'),
    `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const url = new URL(args.find((a) => a.startsWith('https://')));
const sites = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'responses.json'))}, 'utf8'));
const res = sites[url.hostname]?.[url.pathname] ?? { status: 404 };
fs.writeFileSync(after('-o'), res.body ?? '');
fs.writeFileSync(after('-D'), 'HTTP/2 ' + (res.status ?? 200) + '\\n' + (res.headers ?? '') + '\\n');
process.stdout.write(String(res.status ?? 200));
`,
  );
  chmodSync(join(dir, 'bin/dig'), 0o755);
  chmodSync(join(dir, 'bin/curl'), 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function verify(app, worker) {
  writeFileSync(join(dir, 'responses.json'), JSON.stringify({ 'app.test': app, 'worker.test': worker }));
  const run = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      HOST: 'app.test',
      WORKER_HOST: 'worker.test',
      EXPECT: 'pk_live_',
      FORBID: 'pk_test_',
      GITHUB_SHA: '1234567890abcdef',
      DIST: join(dir, 'dist'),
      RETRY_DELAY: '0',
    },
  });
  return { code: run.status, out: run.stdout + run.stderr };
}

describe('verify-live-host', () => {
  it('passes on the live host when it answers', () => {
    const { code, out } = verify(good, {});
    expect(code, out).toBe(0);
    expect(out).toContain('app.test serves');
  });

  it('checks the Worker address when the edge challenges the runner', () => {
    const { code, out } = verify(challenged, good);
    expect(code, out).toBe(0);
    expect(out).toContain('worker.test serves');
  });

  it('does not excuse a 403 that is not a challenge', () => {
    const { code, out } = verify({ '/': { status: 403 } }, good);
    expect(code).toBe(1);
    expect(out).toContain('app.test never served');
  });

  it.each([
    ['an old build', { ...good, '/': { body: 'assets/index-OLD.js' } }, 'never served'],
    ['the wrong Clerk key', { ...good, [`/${BUNDLE}`]: { body: TEST_KEY } }, 'WRONG INSTANCE'],
    ['no Clerk key', { ...good, [`/${BUNDLE}`]: { body: 'startsWith("pk_live_")' } }, 'no pk_live_'],
    ['a missing bundle', { ...good, [`/${BUNDLE}`]: { status: 404 } }, 'could not fetch'],
    ["another build's service worker", { ...good, '/sw.js': { body: 'harvous-cache-1.0.0-00000000' } }, '/sw.js'],
  ])('fails on %s, on either address', (_name, site, message) => {
    for (const run of [verify(site, good), verify(challenged, site)]) {
      expect(run.code, run.out).toBe(1);
      expect(run.out).toContain(message);
    }
  });
});
