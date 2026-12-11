import * as React from "react";

/** Where this browser stands with the shop's account (web only). */
export type AccountStatus = "signedOut" | "signingUp" | "signedIn";

/**
 * The web app's account: a browser must sign in (or create the shop) before the shop's own
 * screens open, like Square or Shopify's admin (plans/research/web-app.md).
 */
export interface HostAccount {
  status: AccountStatus;
  signIn(input: { login: string; password: string }): Promise<void>;
  /** Keeps the login and password until the setup wizard creates the shop with them. */
  startSignUp(input: { login: string; password: string }): void;
  cancelSignUp(): void;
  /** Removes this browser from the shop (on the server too). */
  signOut(): Promise<void>;
}

/** Whether the server answers (web only; the desktop works on its own database). */
export interface HostConnection {
  subscribe(listener: () => void): () => void;
  isOnline(): boolean;
}

/**
 * What the app that mounts the screens is: the desktop (its own database, printers, backups) or
 * a browser (the server, its account, its connection). Screens ask this, never `window.process`.
 */
export interface Host {
  kind: "desktop" | "web";
  account?: HostAccount;
  connection?: HostConnection;
  /** The server ended the user's session (logged out elsewhere or idle too long): back to the PIN screen. */
  onSessionEnded?(listener: () => void): () => void;
}

export const DESKTOP_HOST: Host = { kind: "desktop" };
const HostContext = React.createContext<Host>(DESKTOP_HOST);

export const HostProvider = HostContext.Provider;
export const useHost = () => React.useContext(HostContext);

/** The connection as React state (always online on the desktop). */
export function useOnline(): boolean {
  const { connection } = useHost();
  return React.useSyncExternalStore(
    React.useCallback((listener) => connection?.subscribe(listener) ?? (() => {}), [connection]),
    () => connection?.isOnline() ?? true,
  );
}
