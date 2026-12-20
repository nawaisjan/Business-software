import * as React from "react";
import ReactDOM from "react-dom/client";
import { AppRoot, listenForInstallPrompt, type AccountStatus, type Host } from "@business-suite/app";
import { AUTH_ERROR_CODES, API_CHANNELS, createApi, createHttpTransport } from "@business-suite/api";
import { createBrowserPlatform } from "./browser-platform";
import { browserName } from "./browser-name";

/**
 * The web app (plans/research/web-app.md): the same screens as the desktop, talking to the server
 * over HTTPS. The browser is a device of the shop: its device token is kept in localStorage; who
 * is logged in (the PIN session) lives only in memory, like on a till.
 */

const DEVICE_KEY = "business-suite.device-token";

/** A value React can watch (useSyncExternalStore). */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      if (next === value) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const online = store(navigator.onLine);
const sessionEnded = new Set<() => void>();

const transport = createHttpTransport({
  deviceToken: {
    get: () => localStorage.getItem(DEVICE_KEY),
    set: (token) => (token ? localStorage.setItem(DEVICE_KEY, token) : localStorage.removeItem(DEVICE_KEY)),
  },
  onReachable: online.set,
  onAuthError(code) {
    // The shop is stopped: its own page says how to pay; nobody is logged out.
    if (code === AUTH_ERROR_CODES.shopStopped) return account.set("paused");
    // Whoever was logged in is out; a removed browser also has to sign in again.
    sessionEnded.forEach((l) => l());
    if (code === AUTH_ERROR_CODES.deviceSignedOut) account.set("signedOut");
  },
});

const account = store<AccountStatus>(transport.hasDevice() ? "signedIn" : "signedOut");
let pendingSignUp: { login: string; password: string; invite?: string } | null = null;

const platform = createBrowserPlatform({
  async signUp(onboarding) {
    if (!pendingSignUp) throw new Error("Enter the mobile number or email and password first.");
    const created = await transport.signUp({ ...pendingSignUp, onboarding, deviceName: browserName() });
    pendingSignUp = null;
    account.set("signedIn");
    return { context: created.context, owner: created.user! };
  },
  createPairingCode: transport.createPairingCode,
  approveLink: transport.approveLink,
  standing: transport.standing,
  startPhoneScanner: transport.startPhoneScanner,
  receivePhoneScans: transport.receivePhoneScans,
  stopPhoneScanner: transport.stopPhoneScanner,
  sendPhoneScan: transport.sendPhoneScan,
});
const PLATFORM_BY_CHANNEL = new Map(
  Object.entries(API_CHANNELS).flatMap(([name, channel]) => (platform[name] ? [[channel as string, platform[name]!]] : [])),
);

window.api = createApi((channel, ...args) => PLATFORM_BY_CHANNEL.get(channel)?.(...args) ?? transport.invoke(channel, ...args));

// Back online: the browser says so, or the server answers again while we're offline.
window.addEventListener("offline", () => online.set(false));
const checkServer = () =>
  fetch("/health")
    .then((r) => online.set(r.ok))
    .catch(() => online.set(false));
window.addEventListener("online", checkServer);
setInterval(() => !online.get() && void checkServer(), 15_000);

function WebRoot() {
  const status = React.useSyncExternalStore(account.subscribe, account.get);
  const host = React.useMemo<Host>(
    () => ({
      kind: "web",
      account: {
        status,
        async signIn(input) {
          await transport.signIn({ ...input, deviceName: browserName() });
          account.set("signedIn");
        },
        startSignUp(input) {
          pendingSignUp = input;
          account.set("signingUp");
        },
        cancelSignUp() {
          pendingSignUp = null;
          account.set("signedOut");
        },
        async signOut() {
          try {
            await transport.signOut();
          } finally {
            account.set("signedOut");
          }
        },
        resume: () => account.set("signedIn"),
        replacePin: transport.replacePin,
        contact: transport.contact,
        readPasswordLink: transport.readPasswordLink,
        resetPassword: transport.resetPassword,
        readInvite: transport.readInvite,
      },
      connection: { subscribe: online.subscribe, isOnline: online.get },
      onSessionEnded(listener) {
        sessionEnded.add(listener);
        return () => void sessionEnded.delete(listener);
      },
    }),
    [status],
  );
  return <AppRoot host={host} devTools={import.meta.env.DEV} />;
}

// Installable on phones, with a proper page when there's no internet (public/sw.js). Built page
// only: in development a service worker would get in the way of hot reload.
listenForInstallPrompt();
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

ReactDOM.createRoot(document.getElementById("root")!).render(<WebRoot />);
