/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLERK_PUBLISHABLE_KEY: string;
  readonly VITE_API_BASE_URL?: string;
  /** The day sign-in leaves Clerk (YYYY-MM-DD). Shows members the note about it. docs/CLERK_EXIT.md */
  readonly VITE_SIGN_IN_MOVES_ON?: string;
  readonly VITE_PUBLIC_POSTHOG_KEY?: string;
  readonly VITE_PUBLIC_POSTHOG_HOST?: string;
  readonly PUBLIC_POSTHOG_KEY?: string;
  readonly PUBLIC_POSTHOG_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __harvousCheckServiceWorkerUpdate?: () => void;
  __harvousShowAppUpdateNotice?: (opts?: { needsReload?: boolean }) => void;
}
