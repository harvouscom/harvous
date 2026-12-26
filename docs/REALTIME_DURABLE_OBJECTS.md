# Phase B: Supabase Realtime → Cloudflare Durable Objects

**Status: step 1 and 2 built (2026-12-26); no client uses it yet.** Drafted 2026-08-27. Part of
[INFRA_ENDGAME.md](INFRA_ENDGAME.md).
Prerequisite: [Phase A](CLOUDFLARE_MIGRATION.md) complete — the DOs live on the
Worker that already serves app.harvous.com.

Replaces the entire Supabase Realtime dependency — broadcast, presence, and the
edit lease — with Durable Objects. This is the **only true Supabase lock-in** in
the codebase (everything else is plain Postgres or S3-shaped storage), and it is
deliberately low-risk to move because the system already treats realtime as a
best-effort side channel: `server/utils/realtime.ts` documents "Broadcast is a
best-effort side channel; HTTP sync is authoritative", and every consumer
degrades to polling/manual sync when realtime is unconfigured
(`isSupabaseRealtimeConfigured()` guards).

---

## Current state (verified 2026-08-27)

### Channel families

| Topic | Purpose | Server publisher | Client consumer |
|---|---|---|---|
| `sync-{clerkUserId}` (`syncChannelName`) | cross-device "something changed, pull" | `broadcastInvalidation`, `broadcastInvalidationForSyncPush` in `server/utils/realtime.ts` | `src/hooks/useRealtimeSync.ts` → TanStack Query invalidation + `syncNow()` |
| `space-{spaceId}` (`spaceChannelName`) | shared-space member fan-out + presence | `broadcastInvalidationToSpaceMembers` (member IDs via `getSpaceMemberUserIds` from `shared-space-visit`), `server/utils/broadcast-shared-space-note.ts` | `src/hooks/useSpacePresence.ts` (presence roster) |
| `note-{noteId}` (`noteChannelName`) | "pass the pen" co-edit lease | — (peer-to-peer over the channel) | `src/hooks/useNoteEditLease.ts` |

All wired in `spa/src/App.tsx`. Native: `native/Harvous/Services/HarvousRealtimeSync.swift`
+ `HarvousSupabaseConfig.swift` subscribe with the Supabase Realtime protocol
directly.

### Authorization (dies with Supabase)

- Browser/native use the **anon key** with private channels
  (`REALTIME_PRIVATE_CHANNEL_CONFIG` in `src/lib/supabase-client.ts`); a Clerk
  session JWT is pushed via `realtime.setAuth` on a **45-second timer**.
- Server publishes with the **service role** key.
- RLS on `realtime.messages` (`supabase/realtime-authorization.sql`) calls
  `public.harvous_realtime_topic_allowed(text)` — a `SECURITY DEFINER` plpgsql
  function checking `auth.jwt()->>'sub'` against `SpaceMemberships` / `Notes` /
  `SpaceNotes`. This is the only meaningful stored function in the database.
- Depends on Clerk's native Supabase JWT integration (`role: authenticated`
  claim). All of this disappears with the migration.

---

## Design as built

| Piece | Where |
|---|---|
| The room (one Durable Object per topic) | `cloudflare/realtime-room.ts` |
| `GET /realtime/connect?topic=…`, `POST /realtime/broadcast` | `serveRealtime` in `cloudflare/worker.ts` |
| Who may open a topic | `server/utils/realtime-topic.ts`, asked through `GET /api/realtime/authorize` |
| Publishing from the API | `server/utils/realtime-publish.ts`, called from `server/utils/realtime.ts` |

Topics keep their Supabase names, and the invalidation payload is unchanged.

### Decisions

- **One class, not three.** The draft had a class each for the lease, presence and sync. A room does
  two things, pass on what the API publishes and list who is here, and all three topics are one or
  both of those. The pen stays decided by the clients (`resolvePenHolder`), so the hooks change
  transport and nothing else. A server-held lease belongs with Yjs, below.
- **Auth is asked on Fly at connect time.** The browser sends its Clerk session token as a second
  WebSocket subprotocol, because it cannot set headers there. The cookie is ignored: a cookie would
  let any site open the socket. The native app sends `Authorization`.
- **Presence sockets are re-checked.** After 10 minutes a `space-` or `note-` socket is told to
  reconnect at the next change, so someone removed from a space stops seeing it. `userId` in a
  presence entry comes from the API, not from the client.
- **No new secret.** The publishing secret is an HMAC of `BACKUP_CRON_SECRET`, which Fly and GitHub
  already share. `cloudflare-deploy.yml` gives the Worker the derived value on each deploy, so
  **after rotating `BACKUP_CRON_SECRET`, run that workflow**.
- **The API publishes to the Worker's `workers.dev` address** (`REALTIME_ORIGIN` in `fly.toml`). Bot
  protection on `app.harvous.com` challenges servers.
- **`wrangler rollback` cannot go back past the deploy that created the class.** Revert the code and
  deploy instead.

---

## Migration mechanics

1. Build the room + the connect/broadcast routes on the Worker;
   deploy dark (no client uses them).
2. **Dual-publish window:** `server/utils/realtime.ts` publishes to both
   Supabase and the Worker. It's fire-and-forget already; the dual write is two
   lines.
3. Move web hooks one at a time behind a flag (mirror the existing
   `isSupabaseRealtimeConfigured()` gating): `useRealtimeSync` first (lowest
   stakes — worst case is falling back to polling, which is the designed
   behavior), then `useSpacePresence`, then `useNoteEditLease`.
4. Native: rewrite `HarvousRealtimeSync.swift` from the Supabase protocol to a
   plain `URLSessionWebSocketTask` against `/realtime/connect` — simpler than
   what it replaces (no Supabase phoenix-channel framing, no 45s token timer;
   reconnect with a fresh Clerk token instead). Native tolerates realtime being
   absent (HTTP sync authoritative), so this can lag the web cutover safely.
5. Delete: `src/lib/supabase-client.ts`'s realtime client, the 45s `setAuth`
   timer, `supabase/realtime-authorization.sql`, the
   `harvous_realtime_topic_allowed` function (SQL `DROP FUNCTION`), the
   Clerk↔Supabase JWT integration in the Clerk dashboard, and the
   `@supabase/supabase-js` import from the client bundle (bundle-size win —
   measure with `npm run perf:check` and pocket the ratchet).

## Verification

- Two browsers, one note: pen passes, and closing the holder's tab releases it.
- Two browsers, one space: presence roster converges on join/leave.
- Edit on device A → device B receives invalidation and refetches (network log
  shows the query refire) with realtime on; with the Worker route disabled, B
  still converges via polling — the fallback must survive the migration.
- Native macOS + web simultaneously on a shared-space note.
- Soak metric: DO request + duration billing for a week; expected ≈ $0 at
  current scale (hibernated sockets don't bill duration).

## Future: Yjs co-editing

With a room per note in place, true collaborative editing is the same shape one
level deeper: a Yjs doc hosted per note DO (the `y-durableobjects` pattern),
TipTap's Yjs bindings on the client, snapshots persisted through the existing
note-versioning tables. That supersedes the pen-passing lease in Shared Spaces —
the paid product — and is the strongest product argument for this phase. Not in
scope for the migration; design it as its own effort after B lands.

## How to execute

One session for the Worker/DO classes + dual publish, one for the web hook
cutover, one for native. Read `.claude/agents/data-agent context` first — the
sync semantics (`updatedAt` watermark, "HTTP sync is authoritative") are
load-bearing invariants; this phase must not touch them, only the nudge layer
above them.
