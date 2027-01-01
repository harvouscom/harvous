/**
 * Keeps the admin's open page current: when a ticket, church request or problem is handled
 * anywhere (Slack, another tab, a member asking), what shows it is read again.
 */
import { useEffect, useRef } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { useQueryClient } from '@tanstack/react-query';
import { ADMIN_CHANGE_KEYS, ADMIN_LIVE_TOPIC, adminChangeOf, type AdminChange } from '@/lib/admin-live';
import { isRealtimeConfigured, openRealtimeTopic } from '@/lib/realtime-client';

/** One change can arrive a few times over. */
const SETTLE_MS = 150;
const BUSY_RETRY_MS = 1_500;

/** Reading again can take the open item away, and with it a note half written or a question half answered. */
function inTheMiddleOfSomething(): boolean {
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const el = document.activeElement;
  return (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value.trim() !== '';
}

export function useAdminLive(): void {
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isRealtimeConfigured()) return undefined;
    const changed = new Set<AdminChange>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const readAgain = () => {
      timer = null;
      if (inTheMiddleOfSomething()) {
        timer = setTimeout(readAgain, BUSY_RETRY_MS);
        return;
      }
      for (const what of changed) void queryClient.invalidateQueries({ queryKey: ADMIN_CHANGE_KEYS[what] });
      changed.clear();
    };
    const note = (...what: AdminChange[]) => {
      what.forEach((w) => changed.add(w));
      timer ??= setTimeout(readAgain, SETTLE_MS);
    };

    const topic = openRealtimeTopic(ADMIN_LIVE_TOPIC, () => tokenRef.current(), {
      onInvalidate: (payload) => {
        const what = adminChangeOf(payload);
        if (what) note(what);
      },
      onReconnect: () => note('ticket', 'church', 'problem'),
    });
    return () => {
      if (timer != null) clearTimeout(timer);
      topic.close();
    };
  }, [queryClient]);
}
