/**
 * Who else is in a shared/public space right now.
 */
import { useAuth } from '@clerk/clerk-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isRealtimeConfigured, openRealtimeTopic, spaceChannelName } from '@/lib/realtime-client';

export interface SpacePresenceUser {
  userId: string;
  displayName: string;
  color: string;
}

function parsePresencePayload(raw: unknown): SpacePresenceUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const userId = typeof o.userId === 'string' ? o.userId : '';
  if (!userId) return null;
  return {
    userId,
    displayName: typeof o.displayName === 'string' ? o.displayName : 'Member',
    color: typeof o.color === 'string' ? o.color : 'blue',
  };
}

export function useSpacePresence(
  spaceId: string | null | undefined,
  self: { displayName: string; color: string } | null,
): SpacePresenceUser[] {
  const { userId, getToken, isSignedIn } = useAuth();
  const [others, setOthers] = useState<SpacePresenceUser[]>([]);
  // Clerk recreates getToken often; the socket must not be torn down for that.
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  const normalizedSpaceId = useMemo(() => {
    const t = (spaceId ?? '').trim();
    if (!t) return '';
    return t.startsWith('space_') ? t : `space_${t}`;
  }, [spaceId]);

  const selfDisplayName = self?.displayName ?? '';
  const selfColor = self?.color ?? '';

  useEffect(() => {
    if (!normalizedSpaceId || !userId || !isSignedIn || !self || !isRealtimeConfigured()) {
      setOthers((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const topic = openRealtimeTopic(spaceChannelName(normalizedSpaceId), () => getTokenRef.current(), {
      onPresence: (entries) => {
        const users = entries
          .map(parsePresencePayload)
          .filter((user): user is SpacePresenceUser => user !== null && user.userId !== userId);
        setOthers([...new Map(users.map((u) => [u.userId, u])).values()]);
      },
    });
    topic.track({ displayName: selfDisplayName, color: selfColor });

    return () => {
      setOthers((prev) => (prev.length === 0 ? prev : []));
      topic.close();
    };
  }, [normalizedSpaceId, userId, isSignedIn, selfDisplayName, selfColor]);

  return others;
}

/** Short label for the presence strip ("Sarah is here" / "2 people studying"). */
export function formatSpacePresenceLabel(users: SpacePresenceUser[]): string | null {
  if (users.length === 0) return null;
  if (users.length === 1) return `${users[0].displayName} is here`;
  if (users.length === 2) return `${users[0].displayName} and ${users[1].displayName} are here`;
  return `${users.length} people studying`;
}
