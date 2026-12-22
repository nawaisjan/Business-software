/** Shapes for the desktop-only calls (backups, printers), shared so the contract is complete. */

export interface BackupStatus {
  folder: string;
  lastAutomaticAt: number | null;
  count: number;
  lastError: string | null;
}

/** The desktop app's own update (apps/desktop/electron/updates.ts); the web is always "none". */
export type UpdateStatus = { state: "none" } | { state: "downloading"; percent: number } | { state: "ready"; version: string };

export type BackupResult = { path: string } | { cancelled: true };
export type RestoreResult = { restored: true } | { cancelled: true };

export interface PrinterInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
}

export interface SilentPrintOptions {
  deviceName: string;
  /** Paper width and the measured content height, in mm. */
  widthMm: number;
  heightMm: number;
  copies: number;
}

/**
 * This computer's link to the shop online (plans/research/sync-engine.md, B5).
 * - mode "local": it works on its own (never put online); "online": it syncs; "stopped": it was online
 *   and the owner stopped that (it works on its own, "Put online again" picks up where it stopped);
 *   "browser": the web app.
 * - state: synced, syncing, offline (can't reach the server, keeps working), problem (sync stopped:
 *   `message` says why), paused (the shop is stopped, not paid: sends again by itself once it's open),
 *   removed (the owner removed this till).
 */
export interface SyncStatus {
  mode: "local" | "online" | "stopped" | "browser";
  state: "synced" | "syncing" | "offline" | "problem" | "paused" | "removed";
  /** Changes made here that haven't reached the server yet. */
  waiting: number;
  /** Remembered over restarts; null until the first time. */
  lastSyncedAt: number | null;
  /** Why the last try didn't work, kept while the next one runs; null once one does. */
  failure: "offline" | "problem" | "paused" | "removed" | null;
  /** While the shop's first upload runs: rows sent of all. */
  upload: { sent: number; total: number } | null;
  /** While a new till downloads the shop: tables arrived of all. */
  download: { done: number; total: number } | null;
  message: string | null;
  /** Grows each time changes made elsewhere arrive, so open screens can refresh. */
  received: number;
  server: string;
  /** Desktop: this computer's clock against the server's (packages/types clock.ts); the screens use the same. */
  clock?: { offset: number; wrong: boolean };
}

/** "I don't have my code": the message the owner sends us on WhatsApp, and until when our code for it works. */
export interface PinHelpRequest {
  message: string;
  /** Our WhatsApp number, or "" (the owner picks the chat). */
  whatsApp: string;
  expiresAt: number;
}

/** The owner's online login for a shop that worked offline. */
export interface GoOnlineInput {
  login: string;
  password: string;
}

/** A new computer joins a shop that is already online: with the owner's code, or the owner's login (and branch). */
export type JoinShopInput = { deviceName: string } & ({ code: string } | { login: string; password: string; branchId?: string });

/** Joined (the shop downloads), or a shop with several branches: which one is this computer at? */
export type JoinShopResult = { joined: true } | { branches: { id: string; name: string }[] };

/** "Scan with your phone": the link this computer shows as a QR code, valid for 10 minutes. */
export type LinkCode = { url: string; expiresAt: number };
/** Not approved yet, too late (show a new code), or approved and joined (the shop downloads). */
export type LinkStatus = { waiting: true } | { expired: true } | { joined: true };

/** A one-time code for a new till at a branch (the owner confirms with their PIN). */
export interface PairingCodeInput {
  branchId: string;
  pin: string;
}
export interface PairingCode {
  code: string;
  expiresAt: number;
}
