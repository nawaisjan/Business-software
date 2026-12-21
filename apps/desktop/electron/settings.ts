import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { DbClient } from "@business-suite/db";
import { getDbPath, closeDb } from "./db";
import { backupsDir } from "./backups";
import type { BackupResult, RestoreResult } from "@business-suite/api";

const require = createRequire(import.meta.url);
const { app, dialog } = require("electron") as typeof import("electron");

function timestampedFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `business-suite-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.db`;
}

/**
 * Checkpoints WAL data into the main file first so the backup is one self-contained
 * file a non-technical owner can copy to a USB drive, not three files that only make
 * sense together.
 */
export async function backupNow(db: DbClient): Promise<BackupResult> {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Backup Business Data",
    defaultPath: timestampedFilename(),
    filters: [{ name: "Backup file", extensions: ["db"] }],
  });

  if (canceled || !filePath) {
    return { cancelled: true };
  }

  db.$client.pragma("wal_checkpoint(TRUNCATE)");
  fs.copyFileSync(getDbPath(), filePath);
  return { path: filePath };
}

/**
 * Restoring overwrites the live database file, so the connection must close first —
 * and since better-sqlite3 can't safely reopen a swapped-out file mid-session, the
 * app relaunches immediately after, which is the one point in this whole codebase
 * where main.ts's normal startup (initDb + registerIpcHandlers) runs a second time.
 */
export interface RestoreMarker {
  at: number;
  filePath: string;
  fileName: string;
  actor: { id: string; name: string } | null;
}

function restoreMarkerPath() {
  return path.join(app.getPath("userData"), "restored-from-backup.json");
}

/** Whether the app is starting on a database that was just put back from a backup. */
export const justRestored = () => fs.existsSync(restoreMarkerPath());

/**
 * Reads and removes the note a restore leaves behind, so the relaunched app can record the
 * restore in the activity log of the restored database. Null when there was no restore.
 */
export function takeRestoreMarker(): RestoreMarker | null {
  const file = restoreMarkerPath();
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as RestoreMarker;
  } catch {
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

export async function restoreFromBackup(actor: RestoreMarker["actor"] = null): Promise<RestoreResult> {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Restore Business Data",
    // Opens in the automatic backups folder; any other .db backup can still be chosen.
    defaultPath: backupsDir(),
    properties: ["openFile"],
    filters: [{ name: "Backup file", extensions: ["db"] }],
  });

  if (canceled || filePaths.length === 0) {
    return { cancelled: true };
  }

  const dbPath = getDbPath();
  closeDb();

  fs.copyFileSync(filePaths[0]!, dbPath);
  const marker: RestoreMarker = { at: Date.now(), filePath: filePaths[0]!, fileName: path.basename(filePaths[0]!), actor };
  fs.writeFileSync(restoreMarkerPath(), JSON.stringify(marker));
  for (const suffix of ["-wal", "-shm"]) {
    const sidecar = dbPath + suffix;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }

  app.relaunch();
  app.exit();
  return { restored: true };
}
