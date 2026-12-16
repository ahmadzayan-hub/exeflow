/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "register" bundles the private register from data/private; anything else ships the fictional showcase only */
  readonly VITE_DATASET?: "register" | "showcase";
  /** "1" registers the offline service worker (set by the Vercel build; the local Windows package leaves it off). */
  readonly VITE_PWA?: string;
}

declare module "@register" {
  const value: unknown;
  export default value;
}
