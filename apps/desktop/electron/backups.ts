import path from "node:path";
import { createRequire } from "node:module";
import type Database from "better-sqlite3";
import {
  createBackup,
  isDailyBackupDue,
  listBackups,
  pruneBackups,
  type BackupFile,
  type BackupKind,
} from "@business-suite/db/backup";
import type { BackupStatus } from "@business-suite/api";

const require = createRequire(import.meta.url);
const { app, shell } = require("electron") as typeof import("electron");

/** How many backups of each kind to keep (see plans/research/audit-and-backups.md). */
const KEEP: Record<BackupKind, number> = { daily: 30, "pre-update": 10, manual: 20, "pre-online": 5 };
const CHECK_EVERY_MS = 60 * 60 * 1000;

export function backupsDir(): string {
  return path.join(app.getPath("userData"), "backups");
}

let lastError: string | null = null;

/** Takes a backup of `kind` into the backups folder and prunes old ones of that kind. */
export async function backupInto(sqlite: Database.Database, kind: BackupKind): Promise<BackupFile> {
  try {
    const file = await createBackup(sqlite, backupsDir(), kind);
    pruneBackups(backupsDir(), kind, KEEP[kind]);
    lastError = null;
    return file;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

/**
 * Daily automatic backup: checked right away and then every hour, so a till that is never
 * closed still gets one backup a day. A failure is logged and shown in Settings; it never
 * stops the shop from working.
 */
export function startAutomaticBackups(getSqlite: () => Database.Database): () => void {
  let running = false;
  const tick = async () => {
    if (running || !isDailyBackupDue(backupsDir(), Date.now())) return;
    running = true;
    try {
      await backupInto(getSqlite(), "daily");
    } catch (err) {
      console.error("Automatic backup failed:", err);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  return () => clearInterval(timer);
}

export function getBackupStatus(): BackupStatus {
  const all = listBackups(backupsDir());
  const lastDaily = all.find((b) => b.kind === "daily" || b.kind === "pre-update");
  return { folder: backupsDir(), lastAutomaticAt: lastDaily?.createdAt ?? null, count: all.length, lastError };
}

export async function openBackupsFolder(): Promise<void> {
  const error = await shell.openPath(backupsDir());
  if (error) throw new Error(error);
}
