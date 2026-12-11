import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type DbClient = ReturnType<typeof createDbClient>;

/** The `tx` handed to a `db.transaction(tx => …)` callback — for functions that must run inside a caller's transaction. */
export type DbTransaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

export function createDbClient(filePath: string) {
  const sqlite = new Database(filePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}
