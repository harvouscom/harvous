/**
 * Live updates: one room per topic, on Cloudflare Durable Objects
 * (docs/REALTIME_DURABLE_OBJECTS.md).
 *
 * A topic is what a Supabase Realtime channel was, with the same names:
 *   sync-{userId}   the API says something changed; that person's devices refetch
 *   space-{spaceId} who is in a shared space
 *   note-{noteId}   who has a note open, and who holds the pen
 *
 * One class for all three, because a room does only two things: pass on what the API publishes,
 * and tell everyone who is here. Deciding who holds the pen stays in the clients
 * (resolvePenHolder), as it was: every client reads the same list and reaches the same answer.
 *
 * Everything here is a nudge. HTTP sync is authoritative, so a lost message costs freshness,
 * never data.
 *
 * Sockets use the hibernation API: an idle room is evicted from memory and not billed, and its
 * sockets stay open. So nothing may be kept in a field; what a socket needs is in its attachment.
 */

/** What the Worker tells the room about a socket it has already authorized. */
export const ROOM_USER_HEADER = 'x-harvous-room-user';
export const ROOM_PRESENCE_HEADER = 'x-harvous-room-presence';

/** The subprotocol a client must offer, next to its session token. */
export const REALTIME_PROTOCOL = 'harvous.v1';

/**
 * Who may be in a space or note is decided when a socket opens, so a socket is only believed for
 * this long. After it, the client is told to reconnect and is asked again: someone removed from a
 * space stops seeing who is there. A `sync-` topic is the person's own and never expires.
 */
const PRESENCE_AUTH_TTL_MS = 10 * 60_000;

/** Close code for "connect again". Clients reconnect on every close; this one is not a fault. */
const CLOSE_REAUTHORIZE = 4001;

const MAX_CLIENT_MESSAGE_CHARS = 2_000;

interface Presence {
  displayName: string;
  color: string;
  holding: boolean;
  claimedAt: number;
}

interface SocketState {
  userId: string;
  openedAt: number;
  /** Only `space-` and `note-` rooms have presence. */
  presence: boolean;
  state: Presence | null;
}

export class RealtimeRoom {
  constructor(private readonly ctx: DurableObjectState) {
    // Answered by the runtime without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Only reachable from the Worker, which has already checked the caller. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') === 'websocket') return this.join(request);
    const message = await request.text();
    for (const socket of this.ctx.getWebSockets()) send(socket, message);
    return new Response(null, { status: 204 });
  }

  private join(request: Request): Response {
    const userId = request.headers.get(ROOM_USER_HEADER);
    if (!userId) return new Response('Forbidden', { status: 403 });

    const { 0: client, 1: server } = new WebSocketPair();
    const state: SocketState = {
      userId,
      openedAt: Date.now(),
      presence: request.headers.get(ROOM_PRESENCE_HEADER) === '1',
      state: null,
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(state);
    if (state.presence) this.sendPresence();

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': REALTIME_PROTOCOL },
    });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    const attachment = socket.deserializeAttachment() as SocketState;
    if (!attachment.presence || typeof message !== 'string' || message.length > MAX_CLIENT_MESSAGE_CHARS) return;
    const state = parseTrack(message);
    if (!state) return;
    socket.serializeAttachment({ ...attachment, state } satisfies SocketState);
    this.sendPresence();
  }

  webSocketClose(socket: WebSocket): void {
    this.leave(socket);
  }

  webSocketError(socket: WebSocket): void {
    this.leave(socket);
  }

  private leave(socket: WebSocket): void {
    const { presence, state } = socket.deserializeAttachment() as SocketState;
    if (presence && state) this.sendPresence(socket);
  }

  /** The whole list every time: rooms are small, and a client can never drift from it. */
  private sendPresence(leaving?: WebSocket): void {
    const expired = Date.now() - PRESENCE_AUTH_TTL_MS;
    const sockets: WebSocket[] = [];
    const entries: Array<Presence & { userId: string }> = [];

    for (const socket of this.ctx.getWebSockets()) {
      if (socket === leaving) continue;
      const { userId, openedAt, state } = socket.deserializeAttachment() as SocketState;
      if (openedAt < expired) {
        close(socket);
        continue;
      }
      sockets.push(socket);
      // userId is the one the API vouched for, not one the client sent.
      if (state) entries.push({ ...state, userId });
    }

    const message = JSON.stringify({ event: 'presence', entries });
    for (const socket of sockets) send(socket, message);
  }
}

function parseTrack(message: string): Presence | null {
  let value: unknown;
  try {
    value = JSON.parse(message);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { event, state } = value as { event?: unknown; state?: unknown };
  if (event !== 'track' || !state || typeof state !== 'object') return null;
  const s = state as Record<string, unknown>;
  return {
    displayName: typeof s.displayName === 'string' ? s.displayName.slice(0, 120) : 'Member',
    color: typeof s.color === 'string' ? s.color.slice(0, 40) : 'blue',
    holding: s.holding === true,
    claimedAt: typeof s.claimedAt === 'number' && Number.isFinite(s.claimedAt) ? s.claimedAt : 0,
  };
}

/** A socket that is closing throws. Its client reconnects by itself. */
function send(socket: WebSocket, message: string): void {
  try {
    socket.send(message);
  } catch {
    /* gone */
  }
}

function close(socket: WebSocket): void {
  try {
    socket.close(CLOSE_REAUTHORIZE, 'reauthorize');
  } catch {
    /* gone */
  }
}
