import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openRealtimeTopic, type RealtimeTopic, type RealtimeTopicHandlers } from '../realtime-client';

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  static get last() {
    return FakeSocket.all[FakeSocket.all.length - 1];
  }
  readyState = 0;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    FakeSocket.all.push(this);
  }
  send(message: string) {
    this.sent.push(message);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

let visibility: DocumentVisibilityState;
let topic: RealtimeTopic | undefined;
const getToken = vi.fn<() => Promise<string | null>>();

async function start(handlers: RealtimeTopicHandlers = {}) {
  topic = openRealtimeTopic('note-note_1', getToken, handlers);
  await vi.advanceTimersByTimeAsync(0);
  return topic;
}

async function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubEnv('VITE_REALTIME_ORIGIN', 'wss://live.test');
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  FakeSocket.all = [];
  getToken.mockReset().mockResolvedValue('token-1');
});

afterEach(() => {
  topic?.close();
  topic = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('openRealtimeTopic', () => {
  it('sends the session token as a subprotocol, never in the address', async () => {
    await start();
    expect(FakeSocket.last.url).toBe('wss://live.test/realtime/connect?topic=note-note_1');
    expect(FakeSocket.last.protocols).toEqual(['harvous.v1', 'token-1']);
  });

  it('hands on invalidations and presence, and nothing else', async () => {
    const onInvalidate = vi.fn();
    const onPresence = vi.fn();
    await start({ onInvalidate, onPresence });
    FakeSocket.last.open();
    for (const data of [
      'pong',
      'not json',
      'null',
      '{"event":"presence"}',
      '{"event":"invalidate","payload":{"type":"sync:batch"}}',
      '{"event":"presence","entries":[{"userId":"a"}]}',
    ]) {
      FakeSocket.last.onmessage?.({ data });
    }
    expect(onInvalidate.mock.calls).toEqual([[{ type: 'sync:batch' }]]);
    expect(onPresence.mock.calls).toEqual([[[{ userId: 'a' }]]]);
  });

  it('reconnects with a fresh token, sends its state again, and says what was missed', async () => {
    const onReconnect = vi.fn();
    const opened = await start({ onReconnect });
    opened.track({ holding: true });
    FakeSocket.last.open();
    expect(onReconnect).not.toHaveBeenCalled();

    getToken.mockResolvedValue('token-2');
    FakeSocket.last.fail();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.last.protocols[1]).toBe('token-2');
    FakeSocket.last.open();
    expect(FakeSocket.last.sent).toEqual(['{"event":"track","state":{"holding":true}}']);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('comes straight back when the room asks who this is again', async () => {
    await start();
    FakeSocket.last.open();
    FakeSocket.last.fail(4001);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('backs off from a room that keeps refusing', async () => {
    await start();
    for (let i = 0; i < 200; i++) {
      if (FakeSocket.last.readyState === 0) FakeSocket.last.fail();
      await vi.advanceTimersByTimeAsync(3_000);
    }
    // Ten minutes. Without a backoff this would be one a second.
    expect(FakeSocket.all.length).toBeLessThan(20);
  });

  it('drops a connection that stops answering', async () => {
    const onOpenChange = vi.fn();
    await start({ onOpenChange });
    const first = FakeSocket.last;
    first.open();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(first.sent).toEqual(['ping']);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('is quiet in a hidden tab and catches up on return', async () => {
    await start();
    FakeSocket.last.open();
    await setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.last.sent).toEqual([]);
    FakeSocket.last.fail();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSocket.all).toHaveLength(1);
    await setVisibility('visible');
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('stays closed, even when closed while the token was on its way', async () => {
    const opened = openRealtimeTopic('note-note_1', getToken, {});
    opened.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.all).toHaveLength(0);
  });
});
