import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import path from "node:path";
import { createRequire } from "node:module";
import * as schema from "@business-suite/db/schema";

const require = createRequire(import.meta.url);

/** In-memory DB with the real migrations applied — used by every DB-backed core test. */
export function createTestDb() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  const dbPackageJson = require.resolve("@business-suite/db/package.json");
  migrate(db, { migrationsFolder: path.join(path.dirname(dbPackageJson), "migrations") });
  return db;
}
