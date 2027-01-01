/**
 * The Cloudflare Worker fronting app.harvous.com / new.harvous.com.
 *
 * Replaces five things Netlify used to do (docs/CLOUDFLARE_MIGRATION.md):
 *   1. reverse-proxy /api/* to the Hono API on Fly
 *   2. the crawler-UA rewrite on /shared/* (was netlify/edge-functions/shared-og.ts)
 *   3. the stale-hashed-asset 404 guard (was a rule in public/_redirects)
 *   4. the legacy 301/302 redirects (were [[redirects]] blocks in netlify.toml)
 *   5. SPA fallback + static hosting (the `assets` binding in wrangler.jsonc)
 *
 * Everything else — Fly, PlanetScale, Clerk, Polar — is untouched. The SPA, the native
 * app, and the offline queue keep calling app.harvous.com and must not be able to
 * tell the difference.
 */

import { REALTIME_PROTOCOL, ROOM_PRESENCE_HEADER, ROOM_USER_HEADER } from './realtime-room';
import { DOOR_HEADER, whoCameIn } from '../shared/test-site-door';

/** Durable Object classes have to be exported by the Worker's entry module. */
export { RealtimeRoom } from './realtime-room';

interface Env {
  ASSETS: Fetcher;
  /** https://harvous.fly.dev — set in wrangler.jsonc, per-env. */
  API_ORIGIN: string;
  /** Inline note images. See docs/STORAGE_R2_MIGRATION.md. */
  ATTACHMENTS?: R2Bucket;
  /** Live updates, one room per topic (docs/REALTIME_DURABLE_OBJECTS.md). */
  REALTIME: DurableObjectNamespace;
  /** Shared with the API. Set by cloudflare-deploy.yml; without it nothing can be published. */
  REALTIME_SECRET?: string;
  /** `on` only for the private Harvous 4 test site (wrangler.test-site.jsonc, docs/TEST_SITE.md). */
  TEST_SITE?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

/**
 * Case-insensitive substrings matched against User-Agent.
 * Ported verbatim from netlify/edge-functions/shared-og.ts (deleted in the Netlify
 * cleanup, Nov 2026). This is now the only copy.
 *
 * Note what does NOT come across: Netlify's declaration-level `config` matchers, which
 * existed as a *billing gate* (Aug 2026 bot floods burned ~772K of 1M free invocations
 * because a bare path glob invoked the function for every hit). Cloudflare's
 * `run_worker_first` has no UA filter, so this list is now only a behavioural check —
 * the cost question is handled by the plan tier instead.
 */
const CRAWLER_UA_SNIPPETS = [
  'facebookexternalhit',
  'Facebot',
  'Twitterbot',
  'LinkedInBot',
  'Slackbot',
  'Slack-ImgProxy',
  'Discordbot',
  'TelegramBot',
  'WhatsApp',
  'Applebot',
  'facebookcatalog',
  'meta-externalagent',
  'Pinterestbot',
  'Embedly',
  'Quora Link Preview',
  'outbrain',
  'vkShare',
  'W3C_Validator',
  'redditbot',
  'SkypeUriPreview',
  'Iframely',
  'Googlebot',
  'bingbot',
  'Baiduspider',
  'DuckDuckBot',
  'YandexBot',
  'ia_archiver',
];

const CONNECT_DISCOVERY = new Set([
  '/.well-known/oauth-authorization-server/api/auth',
  '/.well-known/openid-configuration/api/auth',
]);

const SHARE_PATH = /^\/shared\/(note|thread)\/([A-Za-z0-9]{12})\/?$/;

/**
 * Mirrors DEDICATED_PROTOTYPE_HOSTS in src/lib/prototype-path.ts. Keep the two in sync:
 * the app decides whether `/prototype` is a live route from this same set, and the
 * /prototype strip below is only correct on hosts that are in it.
 *
 * `localhost` is omitted deliberately — it is in the app's set for dev, but this Worker
 * never serves it.
 */
const DEDICATED_PROTOTYPE_HOSTS = new Set(['app.harvous.com', 'new.harvous.com', 'next.harvous.com', 'family-test.harvous.com']);

function isCrawler(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return CRAWLER_UA_SNIPPETS.some((snippet) => ua.includes(snippet.toLowerCase()));
}

/**
 * The [[redirects]] blocks from netlify.toml.
 *
 * THE ONE PLACE THIS WORKER IS NOT BYTE-FAITHFUL TO TODAY'S PRODUCTION — read before
 * assuming it is a regression. Verified against app.harvous.com on 2026-08-30: every one of
 * these rules is currently DEAD. `public/_redirects` ends in a `/* -> /index.html 200`
 * catch-all which Netlify evaluates first, so /thread_abc123 and /prototype/dashboard both
 * return the SPA shell at 200 and these [[redirects]] never fire. The Worker runs before the
 * asset lookup, so implementing them here makes them work for the first time.
 *
 * Kept deliberately, because the alternative is porting known-dead config into a fresh
 * implementation to preserve an ordering accident:
 *   - /thread_ /note_ /space_ (301): pure legacy-bookmark repair. Today those URLs reach the
 *     SPA's not-found state (router.tsx has no matching route — only a legacy `?space=`
 *     query-param reader). Cannot collide with the live /thread/$threadId etc. routes,
 *     which take a slash rather than an underscore.
 *   - /prototype/* (302): safe on exactly the two hosts this Worker serves. Both
 *     app.harvous.com and new.harvous.com are in DEDICATED_PROTOTYPE_HOSTS
 *     (src/lib/prototype-path.ts), where /prototype is never a live route and the SPA
 *     already strips the prefix client-side (spa/src/router.tsx:114). This just does it a
 *     round-trip earlier. On any OTHER host /prototype IS a live route — which is why the
 *     netlify.toml version was host-scoped, and why this must not be reused elsewhere.
 *
 * If either is unwanted, deleting this function is a safe no-op against current behaviour.
 *
 * The /prototype strip was host-scoped in netlify.toml (one block per host). It is
 * host-agnostic here for the reason above, and `new URL(path, url)` preserves whichever
 * host the request arrived on.
 */
function legacyRedirect(url: URL): Response | null {
  const p = url.pathname;

  // 302 — legacy bookmarks from when the prototype lived under /prototype/.
  //
  // HOST-GATED, and it must stay that way. `/prototype` is only a dead prefix on hosts in
  // DEDICATED_PROTOTYPE_HOSTS; everywhere else it is a LIVE route
  // (getPrototypeBasePath() returns '/prototype' when the host is not dedicated), so
  // stripping it there would break the app. status.harvous.com is exactly such a host —
  // it is served by this same build and this same Worker, and spa/src/router.tsx carries
  // the matching rule in so many words: "status.harvous.com owns `/` for the public status
  // page — never send it to /prototype."
  if (DEDICATED_PROTOTYPE_HOSTS.has(url.hostname) && p.startsWith('/prototype/')) {
    return Response.redirect(new URL(p.slice('/prototype'.length) + url.search, url).toString(), 302);
  }

  // 301 — old underscore URL format (/thread_ID) to the current one (/thread/ID).
  for (const [prefix, target] of [
    ['/thread_', '/thread/'],
    ['/note_', '/note/'],
    ['/space_', '/space/'],
  ] as const) {
    if (p.startsWith(prefix)) {
      return Response.redirect(new URL(target + p.slice(prefix.length) + url.search, url).toString(), 301);
    }
  }

  return null;
}

const ATTACHMENTS_PREFIX = '/attachments/';

/**
 * Inline note images: /attachments/<userId>/<noteId>/<uuid>.jpg
 *
 * Public by design — the address is in the note's HTML, and shared
 * notes are read signed out. A key is a random UUID and is never written twice, so a hit can be
 * cached forever; a miss must not be, because the upload may still be on its way.
 */
async function serveAttachment(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const path = url.pathname.slice(ATTACHMENTS_PREFIX.length);
  let key: string;
  try {
    key = decodeURIComponent(path);
  } catch {
    return attachmentNotFound();
  }
  if (!key || key.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return attachmentNotFound();
  }

  const object = await env.ATTACHMENTS?.get(key, { onlyIf: request.headers });
  if (object) {
    const headers = attachmentHeaders(object.httpMetadata?.contentType);
    headers.set('ETag', object.httpEtag);
    // No body means the browser's cached copy is still good.
    if (!('body' in object)) return new Response(null, { status: 304, headers });
    headers.set('Content-Length', String(object.size));
    return new Response(request.method === 'HEAD' ? null : object.body, { headers });
  }

  return attachmentNotFound();
}

/** Bytes someone uploaded, on the app's own origin: never let a browser run them as a page. */
function attachmentHeaders(contentType: string | null | undefined): Headers {
  return new Headers({
    'Content-Type': contentType?.startsWith('image/') ? contentType : 'application/octet-stream',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Access-Control-Allow-Origin': '*',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
  });
}

function attachmentNotFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

const REALTIME_PREFIX = '/realtime/';
const REALTIME_AUTHORIZE_TIMEOUT_MS = 10_000;
/** A space's members, at most, in one publish. The API splits longer lists. */
const REALTIME_MAX_TOPICS = 500;

async function serveRealtime(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/realtime/connect') return connectRealtime(request, env, url);
  if (url.pathname === '/realtime/broadcast') return broadcastRealtime(request, env);
  return new Response('Not found', { status: 404 });
}

/**
 * Open a socket on one topic.
 *
 * A browser cannot set headers on a WebSocket, so the Clerk session token travels as a second
 * subprotocol. The session cookie is deliberately ignored: a cookie is sent whichever site opens
 * the socket. The native app can set headers, and sends `Authorization` as it does everywhere.
 */
async function connectRealtime(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
  const topic = url.searchParams.get('topic') ?? '';
  const [protocol, protocolToken] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
  const authorization =
    request.headers.get('authorization') ??
    (protocol === REALTIME_PROTOCOL && protocolToken ? `Bearer ${protocolToken}` : null);
  if (!topic || !authorization) return new Response('Unauthorized', { status: 401 });

  // The test site's API has the same locked door as its pages.
  const door = env.TEST_SITE === 'on' ? request.headers.get(DOOR_HEADER) : null;
  let answer: { userId?: string; presence?: boolean };
  try {
    const authorize = new URL('/api/realtime/authorize', env.API_ORIGIN);
    authorize.searchParams.set('topic', topic);
    const res = await fetch(authorize, {
      headers: { authorization, ...(door ? { [DOOR_HEADER]: door } : {}) },
      signal: AbortSignal.timeout(REALTIME_AUTHORIZE_TIMEOUT_MS),
    });
    if (!res.ok) return new Response('Not allowed', { status: res.status === 401 || res.status === 403 ? res.status : 502 });
    answer = await res.json();
  } catch {
    return new Response('Upstream unavailable', { status: 502 });
  }
  if (!answer.userId) return new Response('Not allowed', { status: 403 });

  // A fresh header list: the room believes these, so nothing of the caller's may reach it.
  return room(env, topic).fetch('https://room/', {
    headers: {
      upgrade: 'websocket',
      [ROOM_USER_HEADER]: answer.userId,
      [ROOM_PRESENCE_HEADER]: answer.presence ? '1' : '0',
    },
  });
}

/** The API's way in: pass one payload to every topic listed. */
async function broadcastRealtime(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  if (!env.REALTIME_SECRET) return new Response('Not configured', { status: 503 });
  if (!(await sameSecret(request.headers.get('authorization') ?? '', `Bearer ${env.REALTIME_SECRET}`))) {
    return new Response('Unauthorized', { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { topics?: unknown; payload?: unknown } | null;
  const topics = body?.topics;
  if (
    !Array.isArray(topics) ||
    topics.length > REALTIME_MAX_TOPICS ||
    !topics.every((topic): topic is string => typeof topic === 'string' && topic !== '') ||
    !body?.payload
  ) {
    return new Response('Bad request', { status: 400 });
  }

  const message = JSON.stringify({ event: 'invalidate', payload: body.payload });
  const results = await Promise.allSettled(
    topics.map((topic) => room(env, topic).fetch('https://room/', { method: 'POST', body: message })),
  );
  const failed = results.filter((result) => result.status === 'rejected').length;
  return Response.json({ failed }, { status: failed ? 502 : 200 });
}

function room(env: Env, topic: string): DurableObjectStub {
  return env.REALTIME.get(env.REALTIME.idFromName(topic));
}

/** Compared as hashes, so the time taken says nothing about how much of a guess was right. */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map((s) => crypto.subtle.digest('SHA-256', encoder.encode(s))));
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)];
  let difference = 0;
  for (let i = 0; i < x.length; i += 1) difference |= x[i] ^ y[i];
  return difference === 0;
}

/**
 * The private test site: nothing is served to someone Cloudflare Access hasn't let in. The API's
 * broadcast is the exception, because it comes from a machine and carries its own secret.
 */
async function testSiteDoor(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname === '/realtime/broadcast') return null;
  if (!(await whoCameIn(request.headers, env))) {
    return new Response('This is a private test site.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  // Where the app sends someone whose visit has run out (scripts/build-test-site.mjs). Access asks
  // for a new code on the way here, so arriving means they are back in.
  return url.pathname === '/door' ? Response.redirect(new URL('/', url).toString(), 302) : null;
}

/** How long the Worker waits on Fly before answering for it. See the /api/* branch below. */
const API_UPSTREAM_TIMEOUT_MS = 20_000;
const OG_UPSTREAM_TIMEOUT_MS = 45_000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (env.TEST_SITE === 'on') {
      const shut = await testSiteDoor(request, env, url);
      if (shut) return shut;
    }

    // ── /api/* → the Hono API on Fly, streamed both directions.
    //
    // No Netlify-style ~28s proxy ceiling and no duplicated request headers, which is
    // what let CSRF be re-enabled in server/app.ts. Both public/_redirects rules
    // (/api/og/image/* and /api/*) pointed at the same origin, so one branch covers them.
    //
    // The two /.well-known addresses are where an app connecting to Harvous looks for our sign-in
    // (server/auth/connect.ts). Without this it would be handed the app's own page.
    if (url.pathname.startsWith('/api/') || CONNECT_DISCOVERY.has(url.pathname)) {
      const upstream = new URL(url.pathname + url.search, env.API_ORIGIN);
      /*
       * Bounded, and the failure is spelled out.
       *
       * Unbounded, whatever Fly does is what the browser sees — and when the single machine
       * drops a connection mid-request the browser sees Cloudflare's bare 520, which carries
       * no path, no status and no body for the client to report. A 504 with a JSON body is
       * something `api.ts` can parse and `reportApiDiagnostic` can file with its apiPath
       * attached, which is the difference between a diagnosable incident and one open issue
       * reading "HTTP 520".
       *
       * OG image generation gets its own ceiling: it drives Chromium in the API process
       * (server/fly.ts) and is served to crawlers, which wait more patiently than Home does.
       */
      const timeoutMs = url.pathname.startsWith('/api/og/') ? OG_UPSTREAM_TIMEOUT_MS : API_UPSTREAM_TIMEOUT_MS;
      try {
        return await fetch(new Request(upstream.toString(), request), {
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        return new Response(
          JSON.stringify({
            error: timedOut ? 'Upstream timed out' : 'Upstream unavailable',
            code: timedOut ? 'upstream_timeout' : 'upstream_unavailable',
          }),
          {
            status: timedOut ? 504 : 502,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          },
        );
      }
    }

    if (url.pathname.startsWith(ATTACHMENTS_PREFIX)) return serveAttachment(request, env, url);
    if (url.pathname.startsWith(REALTIME_PREFIX)) return serveRealtime(request, env, url);

    // ── Crawlers on share URLs get server-rendered OG meta HTML from Fly so unfurls
    // carry og:title/og:description/og:image. Humans fall through to the SPA shell.
    const share = url.pathname.match(SHARE_PATH);
    if (share && isCrawler(request.headers.get('user-agent'))) {
      const [, kind, token] = share;
      const og = new URL(`/api/og/share/${kind}/${token}`, env.API_ORIGIN);
      return fetch(new Request(og.toString(), request));
    }

    // ── Hashed build assets must NEVER fall through to the SPA shell.
    //
    // Each deploy publishes a fresh dist-spa, so the previous deploy's
    // /assets/*-<hash>.js are gone. Answering those with index.html at 200 text/html
    // (a) fails the module MIME check as "Failed to fetch dynamically imported module"
    // and (b) gets cached by the service worker under the .js URL, making the failure
    // permanent. 404 is the honest answer. Same reasoning as the load-bearing rule this
    // replaces in public/_redirects.
    //
    // VERIFIED 2026-08-30 (wrangler dev, local workerd): this branch is REQUIRED. With
    // /assets/* removed from `run_worker_first`, a missing hashed asset returns
    // `200 text/html` — the SPA shell — which is exactly the poisoning case above.
    // `not_found_handling: "single-page-application"` does NOT exempt extension-bearing
    // paths. Re-confirm once against the deployed workers.dev URL at stage 2, then treat
    // it as settled: /assets/* stays in run_worker_first, and every hashed chunk therefore
    // bills a Worker invocation. That is what the plan-tier decision has to price in.
    if (url.pathname.startsWith('/assets/')) {
      const res = await env.ASSETS.fetch(request);
      const servedHtmlInstead =
        res.ok && (res.headers.get('content-type') ?? '').includes('text/html');
      if (servedHtmlInstead) return new Response('Not found', { status: 404 });
      return res;
    }

    // ── Legacy redirects, then static assets with SPA fallback.
    return legacyRedirect(url) ?? env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
