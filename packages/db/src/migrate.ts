import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrateSqlite } from "./sync-triggers";

const dirname = path.dirname(fileURLToPath(import.meta.url));

const dbPath = process.argv[2];
if (!dbPath) {
  console.error("Usage: tsx src/migrate.ts <path-to-sqlite-file>");
  process.exit(1);
}

const sqlite = new Database(dbPath);
migrateSqlite(sqlite, path.join(dirname, "..", "migrations"));
console.log(`Migrations applied to ${dbPath}`);
sqlite.close();
