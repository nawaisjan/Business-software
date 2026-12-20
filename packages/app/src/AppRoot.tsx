import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Route, Routes } from "react-router-dom";
import { App } from "./App";
import { PhoneScanPage } from "./screens/PhoneScanPage";
import { InvitePage } from "./screens/account/InvitePage";
import { NewPasswordPage } from "./screens/account/NewPasswordPage";
import { AppToastProvider } from "./components/AppToastProvider";
import { DESKTOP_HOST, HostProvider, type Host } from "./lib/host";
import "./lib/i18n";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
    },
  },
});

/**
 * The whole app (every screen), ready to mount. The host — the Electron renderer or the web
 * page — provides `window.api` (packages/api) before rendering this, and says what it is
 * (`host`: the desktop by default; the web adds its account and connection).
 * devTools: developer-only screens (the component gallery); never on in a shop's build.
 */
export function AppRoot({ devTools = false, host = DESKTOP_HOST }: { devTools?: boolean; host?: Host } = {}) {
  return (
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <HashRouter>
          <AppToastProvider>
            <HostProvider value={host}>
              <Routes>
                {/* A phone as a till's scanner, from the till's QR code: no sign-in, no shop screens. */}
                <Route path="/scan/:link" element={<PhoneScanPage />} />
                {/* One-time links our team sends to owners (web). */}
                <Route path="/new-password/:token" element={<NewPasswordPage />} />
                <Route path="/start/:token" element={<InvitePage />} />
                <Route path="*" element={<App devTools={devTools} />} />
              </Routes>
            </HostProvider>
          </AppToastProvider>
        </HashRouter>
      </QueryClientProvider>
    </React.StrictMode>
  );
}
