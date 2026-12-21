import path from "node:path";
import { userInfo } from "node:os";
import { createRequire } from "node:module";
import { sql } from "drizzle-orm";
import { createMysqlDbClient, type MysqlDbClient } from "@business-suite/db/mysql";
import { WRONG_STOCK_TOTALS } from "@business-suite/db";
import type { Db } from "../lib/db";

const require = createRequire(import.meta.url);

/** Which database the suite runs on: SQLite (default, like the desktop) or MariaDB (like the server). */
export const TEST_DB: "sqlite" | "mariadb" = process.env.TEST_DB === "mariadb" ? "mariadb" : "sqlite";

let latest: Db | null = null;

/** A fresh, migrated database for one test. */
export async function createTestDb(): Promise<Db> {
  latest = null;
  return (latest = await (TEST_DB === "mariadb" ? freshMariaDb() : freshSqlite()));
}

/** Shops in the current test's database whose ready stock totals don't match their ledger. */
export async function wrongStockTotals(db: Db | null = latest): Promise<unknown[]> {
  if (!db) return [];
  if (TEST_DB === "sqlite") return db.all(sql.raw(WRONG_STOCK_TOTALS));
  const [rows] = await (db as unknown as MysqlDbClient).execute(sql.raw(WRONG_STOCK_TOTALS));
  return rows as unknown as unknown[];
}

/** In-memory SQLite with the real migrations and sync triggers, like the desktop. */
async function freshSqlite(): Promise<Db> {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrateSqlite } = await import("@business-suite/db");
  const schema = await import("@business-suite/db/schema");
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  migrateSqlite(sqlite, path.join(path.dirname(require.resolve("@business-suite/db/package.json")), "migrations"));
  return drizzle(sqlite, { schema }) as unknown as Db;
}

/** A client for the test MariaDB server (optionally on one database). */
export function connectTestMariaDb(database?: string): MysqlDbClient {
  const url = process.env.TEST_MARIADB_URL;
  return url
    ? createMysqlDbClient({ uri: database ? `${url.replace(/\/[^/]*$/, "")}/${database}` : url, connectionLimit: 4 })
    : createMysqlDbClient({
        socketPath: process.env.TEST_MARIADB_SOCKET ?? "/tmp/mysql.sock",
        user: userInfo().username,
        database,
        connectionLimit: 4,
      });
}

type MysqlPool = { getConnection(): Promise<{ query(q: string): Promise<unknown>; release(): void }> };
let mariadb: Promise<{ db: Db; tables: string[] }> | null = null;

/** Prefix of the test databases: one per suite (core: bs_test, server: bs_srv), so suites never drop each other's. */
export const TEST_DB_PREFIX = process.env.TEST_DB_PREFIX ?? "bs_test";

/** The test database of worker `n`. */
export const workerDatabase = (n: number | string) => `${TEST_DB_PREFIX}_${n}`;

/** Creates a worker's database if needed and brings it up to the current migrations (a no-op once applied). */
export async function prepareWorkerDatabase(name: string): Promise<MysqlDbClient> {
  const { migrateMysql } = await import("@business-suite/db/mysql");
  const admin = connectTestMariaDb();
  await admin.execute(sql.raw(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`));
  await (admin.$client as unknown as { end(): Promise<void> }).end();
  const db = connectTestMariaDb(name);
  await migrateMysql(db);
  return db;
}

/**
 * One database per test worker (<prefix>_<n>), created and migrated by the global setup and
 * reused by every file that worker runs; every test starts from empty tables. Connection:
 * TEST_MARIADB_URL, or the local server's socket (TEST_MARIADB_SOCKET, default /tmp/mysql.sock)
 * as the current OS user.
 */
async function freshMariaDb(): Promise<Db> {
  mariadb ??= (async () => {
    const name = workerDatabase(process.env.VITEST_POOL_ID ?? "1");
    const db = await prepareWorkerDatabase(name);
    const [rows] = await db.execute(
      sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ${name} AND table_name NOT LIKE '%drizzle%'`,
    );
    return { db: db as unknown as Db, tables: (rows as unknown as { name: string }[]).map((r) => r.name) };
  })();
  const { db, tables } = await mariadb;
  const connection = await (db.$client as unknown as MysqlPool).getConnection();
  try {
    // DELETE (not TRUNCATE, which rebuilds each table) in one transaction: one commit, not one per table.
    // Synced rows are never deleted (the sync triggers refuse); clearing a test database is maintenance.
    await connection.query("SET FOREIGN_KEY_CHECKS = 0, @bs_maintenance = 1");
    await connection.query("START TRANSACTION");
    for (const table of tables) await connection.query(`DELETE FROM \`${table}\``);
    await connection.query("COMMIT");
    await connection.query("SET FOREIGN_KEY_CHECKS = 1, @bs_maintenance = NULL");
  } finally {
    connection.release();
  }
  return db;
}
