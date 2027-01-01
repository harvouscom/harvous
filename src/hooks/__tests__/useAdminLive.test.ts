import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeTopicHandlers } from '@/lib/realtime-client';

let handlers: RealtimeTopicHandlers;
const close = vi.fn();
const open = vi.fn((_topic: string, _token: unknown, h: RealtimeTopicHandlers) => {
  handlers = h;
  return { track: vi.fn(), close };
});
vi.mock('@/lib/realtime-client', () => ({ isRealtimeConfigured: () => true, openRealtimeTopic: (...a: Parameters<typeof open>) => open(...a) }));
vi.mock('@clerk/clerk-react', () => ({ useAuth: () => ({ getToken: async () => 'token' }) }));
const { useAdminLive } = await import('../useAdminLive');

const mount = () => {
  const client = new QueryClient();
  const readAgain = vi.spyOn(client, 'invalidateQueries');
  const hook = renderHook(() => useAdminLive(), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children) });
  return { ...hook, keys: () => readAgain.mock.calls.map(([f]) => (f as { queryKey: string[] }).queryKey.join('/')) };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('useAdminLive', () => {
  it('reads again only what changed, once for a burst', () => {
    const { keys, unmount } = mount();
    expect(open.mock.calls[0][0]).toBe('admin');
    handlers.onInvalidate?.({ type: 'admin:changed', id: 'ticket' });
    handlers.onInvalidate?.({ type: 'admin:changed', id: 'ticket' });
    handlers.onInvalidate?.({ type: 'admin:changed', id: 'toString' });
    handlers.onInvalidate?.({ type: 'note:updated', id: 'note_1' });
    vi.advanceTimersByTime(200);
    expect(keys()).toEqual(['admin/support']);
    unmount();
    expect(close).toHaveBeenCalled();
  });

  it('waits while a note is being written or a question is open', () => {
    const { keys } = mount();
    document.body.innerHTML = '<textarea>Half a no</textarea>';
    document.querySelector('textarea')!.focus();
    handlers.onInvalidate?.({ type: 'admin:changed', id: 'church' });
    vi.advanceTimersByTime(5_000);
    expect(keys()).toEqual([]);
    document.body.innerHTML = '<div role="dialog"></div>';
    vi.advanceTimersByTime(5_000);
    expect(keys()).toEqual([]);
    document.body.innerHTML = '';
    vi.advanceTimersByTime(1_500);
    expect(keys()).toEqual(['admin/churches']);
  });

  it('catches up on everything after the connection was lost', () => {
    const { keys } = mount();
    handlers.onReconnect?.();
    vi.advanceTimersByTime(200);
    expect(keys()).toEqual(['admin/support', 'admin/churches', 'admin/diagnostics']);
  });
});
