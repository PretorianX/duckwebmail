/// <reference types="vite/client" />

import type { DeployEnvKey } from "./config/deployEnv";

declare global {
  // Runtime deployment configuration injected by `server.mjs` into `index.html`.
  // Used in production where `VITE_*` env is not available at runtime for a prebuilt SPA.
  interface Window {
    __DUCKWEBMAIL_ENV__?: Partial<Record<DeployEnvKey, string>>;
  }
}

export {};
