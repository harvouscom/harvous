/**
 * Hands a live Clerk session over for one of ours. Loaded only for someone who still has one, on
 * their first visit after the change; goes away with Clerk (docs/CLERK_EXIT.md).
 */
import { loadClerkJsScript } from '@clerk/shared/loadClerkJsScript';
import { apiUrl } from '../api';

const PATIENCE_MS = 12_000;

type Clerk = { load: (options: object) => Promise<void>; session?: { getToken: () => Promise<string | null> } | null };

async function handOver(): Promise<boolean> {
  await loadClerkJsScript({
    publishableKey: import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
    clerkJSVariant: 'headless',
  } as Parameters<typeof loadClerkJsScript>[0]);
  const clerk = (window as unknown as { Clerk?: Clerk }).Clerk;
  if (!clerk) return false;
  await clerk.load({});
  const token = await clerk.session?.getToken();
  if (!token) return false;
  const res = await fetch(apiUrl('/api/auth-move/session'), {
    method: 'POST',
    credentials: 'include',
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.ok;
}

/** True when they now have our session. False sends them to the sign-in page, never to an error. */
export async function bringClerkSessionAcross(): Promise<boolean> {
  try {
    return await Promise.race([
      handOver(),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PATIENCE_MS)),
    ]);
  } catch {
    return false;
  }
}
