import { app } from "electron";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { createDbClient, type DbClient } from "@business-suite/db";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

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

export function initDb(): DbClient {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const dbPath = path.join(userDataDir, "business-suite.db");
  resolvedDbPath = dbPath;

  // Migrations run through a plain drizzle instance (not the schema-aware one) —
  // drizzle's migrator only needs raw SQL execution, and doing it this way keeps
  // getDb() honest: nothing reads from the DB until migrations have already applied.
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const migrationDb = drizzle(sqlite);
  migrate(migrationDb, { migrationsFolder: resolveMigrationsFolder() });
  sqlite.close();

  dbClient = createDbClient(dbPath);
  return dbClient;
}
