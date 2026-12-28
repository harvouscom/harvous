#!/usr/bin/env bash
# Assert what the WORLD sees after a deploy, not what the deploy claims: the live host serves
# this build's bundle, with the right Clerk key, and a service worker carrying this build's id.
#
# Cloudflare's bot protection on harvous.com challenges GitHub's runners (403 with
# `cf-mitigated`), which failed every deploy from 2026-10-29 while the site was fine. When, and
# only when, the edge answers that way, the same checks run against the Worker's own
# *.workers.dev address: the same Worker and version, outside the zone the protection covers.
# What that cannot see is the custom domain's routing. Any other failure still fails the deploy.
#
# Env: HOST, WORKER_HOST, EXPECT and FORBID (Clerk key prefixes), GITHUB_SHA.
# Optional: DIST (default dist-spa), RETRY_DELAY in seconds (default 10).
set -uo pipefail

: "${HOST:?}" "${WORKER_HOST:?}" "${EXPECT:?}" "${FORBID:?}" "${GITHUB_SHA:?}"
DIST=${DIST:-dist-spa}
RETRY_DELAY=${RETRY_DELAY:-10}
ATTEMPTS=6

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "::error::$1"; exit 1; }

EXPECTED_BUNDLE=$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' "$DIST/index.html" | head -1)
[ -n "$EXPECTED_BUNDLE" ] || fail "no assets/index-*.js reference in $DIST/index.html"
SHA8=${GITHUB_SHA:0:8}

# Pin the IP from a public resolver: verify against what public DNS answers, never against
# whatever the local box happens to have (docs/CLOUDFLARE_MIGRATION.md). Unpinned without dig.
use_host() {
  TARGET=$1
  CURL=(curl -sS --max-time 30 -H 'Cache-Control: no-cache')
  local ip
  ip=$(dig +short "$TARGET" @1.1.1.1 2>/dev/null | grep -E '^[0-9.]+$' | head -1)
  if [ -n "$ip" ]; then
    CURL+=(--resolve "$TARGET:443:$ip")
    echo "pinned $TARGET to $ip"
  fi
}

# Every fetch lands in a file before it is read: `curl | grep -q` closes the pipe early, and
# pipefail then reports a passing check as a failure. Leaves the headers in $TMP/headers.
STATUS=""
fetch() { # path, output file
  rm -f "$2" "$TMP/headers"
  STATUS=$("${CURL[@]}" "https://$TARGET/$1" -o "$2" -D "$TMP/headers" -w '%{http_code}') || STATUS="000"
  [ "$STATUS" = "200" ]
}

refused_by_edge() {
  [ "$STATUS" = "403" ] && grep -qi '^cf-mitigated:' "$TMP/headers" 2>/dev/null
}

use_host "$HOST"
if ! fetch "" "$TMP/index.html" && refused_by_edge; then
  echo "$HOST: Cloudflare's bot protection challenged this runner. Checking the same Worker at $WORKER_HOST."
  use_host "$WORKER_HOST"
fi

# `/`, the asset and `/sw.js` are separate objects that reach the edge at slightly different
# times, so each one is retried rather than failing a good deploy on a race.
SERVED=""
for attempt in $(seq $ATTEMPTS); do
  if fetch "" "$TMP/index.html"; then
    SERVED=$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' "$TMP/index.html" | head -1)
  fi
  [ "$SERVED" = "$EXPECTED_BUNDLE" ] && break
  echo "attempt $attempt: HTTP $STATUS serving '${SERVED:-nothing}', want '$EXPECTED_BUNDLE'"
  sleep "$RETRY_DELAY"
done
[ "$SERVED" = "$EXPECTED_BUNDLE" ] || fail "$TARGET never served $EXPECTED_BUNDLE from this deploy (last HTTP $STATUS)"

BUNDLE_OK=""
for attempt in $(seq $ATTEMPTS); do
  fetch "$SERVED" "$TMP/bundle.js" && { BUNDLE_OK=1; break; }
  echo "attempt $attempt: HTTP $STATUS for $SERVED"
  sleep "$RETRY_DELAY"
done
[ -n "$BUNDLE_OK" ] || fail "could not fetch $SERVED from $TARGET (last HTTP $STATUS)"

# A trailing run of key characters is what separates a real key from the badge's own
# `startsWith("pk_test_")` literal, which is present in EVERY build by design. Forbidden first:
# the other instance's key is the failure this check exists for.
if grep -qE "${FORBID}[A-Za-z0-9]{20,}" "$TMP/bundle.js"; then
  fail "$TARGET is serving a ${FORBID} Clerk key: WRONG INSTANCE, roll back"
fi
grep -qE "${EXPECT}[A-Za-z0-9]{20,}" "$TMP/bundle.js" || fail "$TARGET is serving a bundle with no ${EXPECT} Clerk key"

# A byte-identical sw.js means the browser never re-runs install/activate, so the previous
# deploy's cache is never dropped. The build id is what prevents that.
SW_OK=""
for attempt in $(seq $ATTEMPTS); do
  fetch "sw.js" "$TMP/sw.js" && grep -q "CACHE_NAME = 'harvous-cache-.*-${SHA8}'" "$TMP/sw.js" && { SW_OK=1; break; }
  echo "attempt $attempt: HTTP $STATUS, /sw.js does not yet carry ${SHA8}"
  sleep "$RETRY_DELAY"
done
[ -n "$SW_OK" ] || fail "$TARGET /sw.js does not carry this build's id (${SHA8}); stale caches will persist"

echo "$TARGET serves $SERVED with a ${EXPECT} key, sw.js pinned to ${SHA8}"
