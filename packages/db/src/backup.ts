import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * Automatic local backups of the single SQLite file (see plans/research/audit-and-backups.md).
 * Uses SQLite's online backup API, so a consistent copy is taken while the app keeps running.
 */
/** pre-online: taken just before a shop that worked offline goes online (B5). */
export type BackupKind = "daily" | "pre-update" | "manual" | "pre-online";

export interface BackupFile {
  path: string;
  name: string;
  kind: BackupKind;
  createdAt: number;
  sizeBytes: number;
}

const NAME_PATTERN = /^(daily|pre-update|manual|pre-online)-(\d{8})-(\d{6})\.db$/;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function backupFileName(kind: BackupKind, at: Date): string {
  const date = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`;
  const time = `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `${kind}-${date}-${time}.db`;
}

function parseBackupName(name: string): { kind: BackupKind; createdAt: number } | null {
  const m = NAME_PATTERN.exec(name);
  if (!m) return null;
  const [, kind, d, t] = m;
  const at = new Date(
    Number(d!.slice(0, 4)),
    Number(d!.slice(4, 6)) - 1,
    Number(d!.slice(6, 8)),
    Number(t!.slice(0, 2)),
    Number(t!.slice(2, 4)),
    Number(t!.slice(4, 6)),
  );
  return { kind: kind as BackupKind, createdAt: at.getTime() };
}

function removeSideFiles(dbPath: string) {
  for (const suffix of ["-wal", "-shm", "-journal"]) fs.rmSync(dbPath + suffix, { force: true });
}

/** Backups in `dir` made by this module, newest first. Other files are ignored. */
export function listBackups(dir: string): BackupFile[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((name) => {
      const parsed = parseBackupName(name);
      if (!parsed) return null;
      const full = path.join(dir, name);
      return { path: full, name, ...parsed, sizeBytes: fs.statSync(full).size };
    })
    .filter((b): b is BackupFile => b !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** True when there is no daily backup yet, or the newest is older than `intervalMs`. */
export function isDailyBackupDue(dir: string, now: number, intervalMs = 24 * 60 * 60 * 1000): boolean {
  const newest = listBackups(dir).find((b) => b.kind === "daily");
  return !newest || now - newest.createdAt >= intervalMs;
}

/** Keeps the newest `keep` backups of one kind; deletes the rest. Returns deleted paths. */
export function pruneBackups(dir: string, kind: BackupKind, keep: number): string[] {
  const old = listBackups(dir)
    .filter((b) => b.kind === kind)
    .slice(keep);
  for (const b of old) {
    fs.unlinkSync(b.path);
    removeSideFiles(b.path);
  }
  return old.map((b) => b.path);
}

/**
 * Writes a consistent copy of the live database into `dir`, then checks it with
 * PRAGMA quick_check. A copy that fails the check is deleted and an error is thrown, so a
 * corrupt file is never left looking like a good backup.
 */
export async function createBackup(
  sqlite: Database.Database,
  dir: string,
  kind: BackupKind,
  at: Date = new Date(),
): Promise<BackupFile> {
  fs.mkdirSync(dir, { recursive: true });
  let name = backupFileName(kind, at);
  // Two backups in the same second (e.g. manual right after daily) must not overwrite.
  for (let i = 1; fs.existsSync(path.join(dir, name)); i++) {
    name = backupFileName(kind, new Date(at.getTime() + i * 1000));
  }
  const target = path.join(dir, name);
  await sqlite.backup(target);

  // The copy inherits the live database's WAL mode, which would leave -wal/-shm side files
  // next to it. Switch it to a normal single-file journal so the backup is ONE
  // self-contained file a shopkeeper can copy to a USB drive.
  const check = new Database(target);
  let result: string;
  try {
    check.pragma("journal_mode = DELETE");
    result = String(check.pragma("quick_check", { simple: true }));
  } finally {
    check.close();
  }
  removeSideFiles(target);
  if (result !== "ok") {
    fs.unlinkSync(target);
    removeSideFiles(target);
    throw new Error(`Backup failed its integrity check (${result}).`);
  }

  const parsed = parseBackupName(name)!;
  return { path: target, name, kind, createdAt: parsed.createdAt, sizeBytes: fs.statSync(target).size };
}
