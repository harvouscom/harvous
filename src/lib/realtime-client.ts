/**
 * Live updates in the browser: one WebSocket per topic, to the rooms in
 * cloudflare/realtime-room.ts (docs/REALTIME_DURABLE_OBJECTS.md).
 *
 * Everything that arrives here is a nudge. HTTP sync is authoritative, so when a socket is down
 * the app is a little stale, never wrong.
 */

import { OWN_SIGN_IN } from '@/lib/own-sign-in';
import { isBrowserSecureContext } from '@/utils/storage-security';

/** Must match REALTIME_PROTOCOL in cloudflare/realtime-room.ts. */
const REALTIME_PROTOCOL = 'harvous.v1';

/** Asked of the room this often while the tab is visible, to notice a connection that died quietly. */
const PING_INTERVAL_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;

/** The room asking for a fresh check of who this is. Must match CLOSE_REAUTHORIZE there. */
const CLOSE_REAUTHORIZE = 4001;

const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 120_000;

type GetToken = () => Promise<string | null>;

/** Our session lives in a cookie the socket can't use, so ask for a token made for this. */
async function fetchLiveToken(): Promise<string | null> {
  const res = await fetch('/api/auth-move/live', { credentials: 'include', cache: 'no-store' });
  return res.ok ? ((await res.json()) as { token: string }).token : null;
}

export interface RealtimeTopicHandlers {
  /** A change someone else made. Only `sync-` topics carry these. */
  onInvalidate?: (payload: unknown) => void;
  /** Everyone who is here, the whole list each time. Only `space-` and `note-` topics have one. */
  onPresence?: (entries: unknown[]) => void;
  onOpenChange?: (open: boolean) => void;
  /** Open again after being open before. Whatever was published in between was missed. */
  onReconnect?: () => void;
}

export interface RealtimeTopic {
  /** Tell the room about this person. Kept, and sent again on every reconnect. */
  track: (state: Record<string, unknown>) => void;
  close: () => void;
}

function realtimeOrigin(): string {
  return String(import.meta.env.VITE_REALTIME_ORIGIN ?? '').trim();
}

export function isRealtimeConfigured(): boolean {
  return isBrowserSecureContext() && realtimeOrigin() !== '';
}

function isTabHidden(): boolean {
  return document.visibilityState === 'hidden';
}

/** Spread out, so a deploy that drops every socket is not answered by every client at once. */
function retryDelayMs(failures: number): number {
  const ceiling = Math.min(RETRY_BASE_MS * 2 ** failures, RETRY_MAX_MS);
  return ceiling / 2 + Math.random() * (ceiling / 2);
}

/**
 * Stay connected to a topic until `close`.
 *
 * A hidden tab does not ping and does not reconnect: there is no open screen to keep fresh, and a
 * steady trickle of traffic is what keeps a phone's radio awake. Coming back does both at once.
 */
export function openRealtimeTopic(topic: string, getToken: GetToken, handlers: RealtimeTopicHandlers): RealtimeTopic {
  let socket: WebSocket | null = null;
  let connecting = false;
  let closed = false;
  let failures = 0;
  let hasOpened = false;
  let tracked: string | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;

  const isOpen = () => socket?.readyState === WebSocket.OPEN;

  const clearPongTimer = () => {
    if (pongTimer != null) clearTimeout(pongTimer);
    pongTimer = null;
  };

  /** Let go of the socket now. A dead connection can take minutes to report its own close. */
  const drop = () => {
    const old = socket;
    socket = null;
    clearPongTimer();
    old?.close();
  };

  const scheduleRetry = () => {
    if (closed || retryTimer != null || isTabHidden()) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, retryDelayMs(failures++));
  };

  const connect = async () => {
    if (closed || connecting || socket || isTabHidden()) return;
    connecting = true;
    let token: string | null = null;
    try {
      token = OWN_SIGN_IN ? await fetchLiveToken() : await getToken();
    } catch {
      /* offline, or the session is refreshing: the retry asks again */
    }
    connecting = false;
    if (closed) return;
    if (!token) {
      scheduleRetry();
      return;
    }

    let next: WebSocket;
    try {
      // A browser cannot set headers here, so the session token travels as a second subprotocol.
      next = new WebSocket(`${realtimeOrigin()}/realtime/connect?topic=${encodeURIComponent(topic)}`, [
        REALTIME_PROTOCOL,
        token,
      ]);
    } catch {
      scheduleRetry();
      return;
    }
    socket = next;

    next.onopen = () => {
      if (socket !== next) return;
      failures = 0;
      if (tracked) next.send(tracked);
      handlers.onOpenChange?.(true);
      if (hasOpened) handlers.onReconnect?.();
      hasOpened = true;
    };
    next.onmessage = (event) => {
      if (socket !== next) return;
      clearPongTimer();
      receive(event.data, handlers);
    };
    next.onclose = (event) => {
      if (socket !== next) return;
      drop();
      handlers.onOpenChange?.(false);
      // Straight back in, so the others hardly see this person leave, or the pen fall free.
      if (event.code === CLOSE_REAUTHORIZE) void connect();
      else scheduleRetry();
    };
  };

  const ping = () => {
    if (isTabHidden() || !isOpen() || pongTimer != null) return;
    socket?.send('ping');
    pongTimer = setTimeout(() => {
      drop();
      handlers.onOpenChange?.(false);
      scheduleRetry();
    }, PONG_TIMEOUT_MS);
  };

  /** The tab is back, or the network is: find out now instead of at the next tick. */
  const wake = () => {
    if (isTabHidden()) return;
    if (isOpen()) {
      ping();
      return;
    }
    if (retryTimer != null) clearTimeout(retryTimer);
    retryTimer = null;
    failures = 0;
    void connect();
  };

  const pingTimer = setInterval(ping, PING_INTERVAL_MS);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  void connect();

  return {
    track(state) {
      tracked = JSON.stringify({ event: 'track', state });
      if (isOpen()) socket?.send(tracked);
    },
    close() {
      closed = true;
      clearInterval(pingTimer);
      if (retryTimer != null) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      drop();
    },
  };
}

function receive(data: unknown, handlers: RealtimeTopicHandlers): void {
  if (typeof data !== 'string' || data === 'pong') return;
  let message: { event?: unknown; payload?: unknown; entries?: unknown } | null;
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  if (message?.event === 'invalidate') handlers.onInvalidate?.(message.payload);
  if (message?.event === 'presence' && Array.isArray(message.entries)) handlers.onPresence?.(message.entries);
}

/** Must match server `syncChannelName` in server/utils/realtime.ts */
export function syncChannelName(userId: string): string {
  return `sync-${userId}`;
}

/** Who is in a shared/public space. */
export function spaceChannelName(spaceId: string): string {
  const id = spaceId.startsWith('space_') ? spaceId : `space_${spaceId}`;
  return `space-${id}`;
}

/**
 * Per-note "pass the pen" topic. Carries presence only: who has the note open and who holds the
 * pen. Note *bodies* travel on each member's `sync-*` topic; never put content here.
 */
export function noteChannelName(noteId: string): string {
  const id = noteId.startsWith('note_') ? noteId : `note_${noteId}`;
  return `note-${id}`;
}
