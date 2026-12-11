/// <reference types="vite/client" />

import type { AppApi } from "@business-suite/api";

declare global {
  interface Window {
    /** The backend, provided by the host (IPC on desktop, HTTPS on the web). */
    api: AppApi;
  }
}
