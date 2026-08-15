/// <reference types="vite/client" />

import type { BusinessSuiteApi } from "../electron/preload";

declare global {
  interface Window {
    api: BusinessSuiteApi;
  }
}
