import { createRequire } from "node:module";
import type { UpdateStatus } from "@business-suite/api";

// Same reason as main.ts: go through the real require() for Electron's own modules.
const require = createRequire(import.meta.url);
const { app } = require("electron") as typeof import("electron");
const { autoUpdater } = require("electron-updater") as typeof import("electron-updater");

/** A till runs all day: look for a new version at start and then every few hours. */
const CHECK_EVERY_MS = 4 * 60 * 60_000;

let status: UpdateStatus = { state: "none" };

/**
 * Updates come from the releases repo (package.json build.publish, channel "stable"). The new
 * version downloads in the background and installs when the app closes; the screens only offer
 * "Restart now" once it is ready. Only the installed app updates: a development run has nothing to replace.
 */
export function startAutomaticUpdates(): void {
  if (!app.isPackaged) return;
  autoUpdater.on("download-progress", (p) => {
    status = { state: "downloading", percent: Math.round(p.percent) };
  });
  autoUpdater.on("update-downloaded", (info) => {
    status = { state: "ready", version: info.version };
  });
  autoUpdater.on("error", (err) => {
    // A failed check or download is retried at the next check; a ready update stays ready.
    if (status.state === "downloading") status = { state: "none" };
    console.error("Update failed:", err);
  });
  const check = () => {
    if (status.state !== "ready") autoUpdater.checkForUpdates().catch(() => {}); // reported by the "error" event
  };
  check();
  setInterval(check, CHECK_EVERY_MS);
}

export function getUpdateStatus(): UpdateStatus {
  return status;
}

/** Closes the app, installs the downloaded version without the installer's screens and opens it again. */
export function installUpdate(): void {
  if (status.state !== "ready") throw new Error("No new version is ready yet.");
  autoUpdater.quitAndInstall(true, true);
}
