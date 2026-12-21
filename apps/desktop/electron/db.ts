import { app } from "electron";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { createDbClient, migrateSqlite, type DbClient } from "@business-suite/db";
import { postHistoryForAllBusinesses, redateOldDeletesForAllBusinesses } from "@business-suite/core";
import { startNewOutbox } from "@business-suite/sync/client";
import Database from "better-sqlite3";
import { backupInto } from "./backups";

const require = createRequire(import.meta.url);

/**
 * Resolves to packages/db/migrations regardless of whether @business-suite/db is a
 * pnpm symlink (dev) or excluded from the packaged app entirely (production — Vite
 * already bundled its runtime code into dist-electron/main.js, so electron-builder's
 * "files" config excludes node_modules/@business-suite/** outright; only the raw
 * .sql migration files still need to exist on disk, copied in via extraResources).
 */
function resolveMigrationsFolder(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "migrations");
  }
  const dbPackageJson = require.resolve("@business-suite/db/package.json");
  return path.join(path.dirname(dbPackageJson), "migrations");
}

/** True when the migrations folder has entries this database hasn't applied yet. */
function hasPendingMigrations(sqlite: Database.Database, migrationsFolder: string): boolean {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
    entries: unknown[];
  };
  const table = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").get();
  if (!table) return journal.entries.length > 0;
  const { applied } = sqlite.prepare("SELECT COUNT(*) AS applied FROM __drizzle_migrations").get() as { applied: number };
  return applied < journal.entries.length;
}

let dbClient: DbClient | undefined;
let resolvedDbPath: string | undefined;

export function getDb(): DbClient {
  if (!dbClient) {
    throw new Error("Database not initialized — call initDb() before getDb()");
  }
  return dbClient;
}

/** The live SQLite file's path — needed by Settings' backup/restore flows. */
export function getDbPath(): string {
  if (!resolvedDbPath) {
    throw new Error("Database not initialized — call initDb() before getDbPath()");
  }
  return resolvedDbPath;
}

/** Closes the live connection — required before overwriting the file during a restore. */
export function closeDb(): void {
  dbClient?.$client.close();
}

/**
 * Records saved before the books existed (or synced from a till that didn't keep them yet) go
 * into the books once (plans/research/accounting.md, step 3). Never stops the app from starting.
 */
async function postHistory(db: DbClient): Promise<void> {
  try {
    for (const [businessId, result] of Object.entries(await postHistoryForAllBusinesses(db))) {
      if (result.entries || result.leftover.length)
        console.log(`Books for ${businessId}: ${result.entries} entries from history`, result.leftover);
    }
  } catch (error) {
    console.error("Couldn't put the shop's history into the books:", error);
  }
}

/**
 * One-time fix: deletes made before 2026-12-13 move to their own date in the books
 * (core books/redate-old-deletes.ts). A backup comes first. Never stops the app from starting.
 */
async function redateOldDeletes(db: DbClient, dbPath: string): Promise<void> {
  try {
    if (!Object.keys(await redateOldDeletesForAllBusinesses(db, { dryRun: true })).length) return;
    const sqlite = new Database(dbPath);
    try {
      await backupInto(sqlite, "pre-update");
    } finally {
      sqlite.close();
    }
    for (const [businessId, moved] of Object.entries(await redateOldDeletesForAllBusinesses(db)))
      console.log(`Books for ${businessId}: ${moved} deleted entries moved to their own date`);
  } catch (error) {
    console.error("Couldn't move old deletes to their own date:", error);
  }
}

/** `restored`: the database was just put back from a backup (settings.ts). */
export async function initDb({ restored }: { restored: boolean }): Promise<DbClient> {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const dbPath = path.join(userDataDir, "business-suite.db");
  resolvedDbPath = dbPath;

  // Migrations (and the sync triggers) run on a plain connection before getDb() exists, so
  // nothing reads from the DB until it is up to date.
  const isExistingDatabase = fs.existsSync(dbPath);
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const migrationsFolder = resolveMigrationsFolder();
  // An update that brings new migrations changes the shop's data structure: take a backup
  // first, so a bad migration can always be undone by restoring it.
  if (isExistingDatabase && hasPendingMigrations(sqlite, migrationsFolder)) {
    await backupInto(sqlite, "pre-update");
  }
  migrateSqlite(sqlite, migrationsFolder);
  sqlite.close();

  dbClient = createDbClient(dbPath);
  if (restored) startNewOutbox(dbClient); // before the first write below
  await postHistory(dbClient);
  await redateOldDeletes(dbClient, dbPath);
  return dbClient;
}
