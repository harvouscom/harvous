/**
 * Stands in for `@clerk/clerk-react` when Harvous's own sign-in is on (the alias in vite.config.ts).
 *
 * About a hundred places ask "who is signed in" through these hooks. Answering them here means none
 * of them change while both ways of signing in exist, and a build without the switch is exactly
 * what it was. Once Clerk is closed the hooks can move to names of our own.
 *
 * What is answered is what the app reads, no more. Addresses, passwords and devices have screens of
 * their own (settings/own-account), so the calls Clerk's screens made for those say they can't.
 */
import '../email-link';
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { setClerkGetToken } from '../../api';
import { openSession, readSession, refreshSession, signOut, subscribeSession, type OwnUser } from '../session';
import { saveName, savePhoto } from '../requests';

/**
 * Not a secret, and proves nothing: the cookie does that. Sending it as a header is what another
 * site can't do, which is the check child account management makes.
 */
const TOKEN = 'harvous';
const getToken = async (): Promise<string | null> => (readSession().status === 'in' ? TOKEN : null);
setClerkGetToken(getToken);

export function ClerkProvider({ children }: { children: ReactNode }) {
  useEffect(openSession, []);
  return <>{children}</>;
}

const useSessionState = () => useSyncExternalStore(subscribeSession, readSession, readSession);

const leave = async (options?: { redirectUrl?: string }) => {
  await signOut();
  if (options?.redirectUrl) window.location.replace(options.redirectUrl);
};
const has = () => false;

export function useAuth() {
  const now = useSessionState();
  return useMemo(
    () => ({
      isLoaded: now.status !== 'loading',
      isSignedIn: now.status === 'loading' ? undefined : now.status === 'in',
      userId: now.status === 'in' ? now.user.id : now.status === 'out' ? null : undefined,
      sessionId: now.status === 'in' ? now.sessionId : null,
      orgId: null,
      orgRole: null,
      getToken,
      has,
      signOut: leave,
    }),
    [now],
  );
}

const notYet = async (): Promise<never> => {
  throw new Error('This part of Settings isn’t here.');
};

function asClerkUser(user: OwnUser) {
  const address = { id: 'email', emailAddress: user.email, verification: { status: 'verified' } };
  const person = {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: [user.firstName, user.lastName].filter(Boolean).join(' ') || null,
    imageUrl: user.image ?? '',
    hasImage: user.image !== null,
    primaryEmailAddressId: address.id,
    primaryEmailAddress: address,
    emailAddresses: [address],
    createdAt: user.createdAt,
    cameFromClerk: user.cameFromClerk,
    passwordEnabled: false,
    deleteSelfEnabled: false,
    // Clerk's own object changes in place, and Settings reads it again after a reload.
    reload: async () => {
      await refreshSession();
      const now = readSession();
      if (now.status === 'in') Object.assign(person, asClerkUser(now.user));
    },
    getSessions: async () => [],
    update: async (changes: { firstName?: string; lastName?: string }) => {
      await saveName(changes.firstName ?? user.firstName, changes.lastName ?? user.lastName);
      await refreshSession();
    },
    setProfileImage: ({ file }: { file: File | null }) => savePhoto(file),
    createEmailAddress: notYet,
    updatePassword: notYet,
    delete: notYet,
  };
  return person;
}

export function useUser() {
  const now = useSessionState();
  return useMemo(
    () => ({
      isLoaded: now.status !== 'loading',
      isSignedIn: now.status === 'loading' ? undefined : now.status === 'in',
      user: now.status === 'in' ? asClerkUser(now.user) : now.status === 'out' ? null : undefined,
    }),
    [now],
  );
}

const clerk = { signOut: leave };
export const useClerk = () => clerk;

export function useSession() {
  const now = useSessionState();
  return { isLoaded: now.status !== 'loading', session: now.status === 'in' ? { id: now.sessionId } : null };
}

/** The server asks for a recent sign-in itself, on the requests that need one. */
export const useReverification = <T,>(action: T): T => action;

/* Clerk's own forms. The pages that hold them show ours instead and never get this far. */
export const useSignIn = () => ({ isLoaded: false, signIn: undefined, setActive: undefined });
export const useSignUp = () => ({ isLoaded: false, signUp: undefined, setActive: undefined });
export const SignIn = () => null;
export const SignUp = () => null;
