import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import * as schema from "./schema-mysql";
import { dropMysqlSyncTriggers, installMysqlSyncTriggers } from "./sync-triggers-mysql";

export interface MysqlConnectionOptions {
  /** mysql://user:pass@host:3306/db — or use socketPath + database for a local server. */
  uri?: string;
  socketPath?: string;
  user?: string;
  password?: string;
  database?: string;
  connectionLimit?: number;
}

/**
 * The server's database (MariaDB 11 / MySQL 8). Same tables as the desktop's SQLite, generated
 * from one schema (scripts/generate-mysql-schema.mjs). Numbers come back as JS numbers (money
 * is integer paisa; SUM() is DECIMAL in MySQL, so decimalNumbers keeps core's arithmetic exact).
 */
export function createMysqlDbClient(options: MysqlConnectionOptions) {
  const common = {
    connectionLimit: options.connectionLimit ?? 10,
    decimalNumbers: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    charset: "utf8mb4",
    timezone: "Z",
  } as const;
  const pool = options.uri
    ? mysql.createPool({ uri: options.uri, ...common })
    : mysql.createPool({
        socketPath: options.socketPath,
        user: options.user,
        password: options.password,
        database: options.database,
        ...common,
      });
  // READ COMMITTED: each statement sees the latest committed data. Writes to one business queue
  // on its change counter (sync-triggers-mysql.ts); under REPEATABLE READ with MariaDB's snapshot
  // isolation (on by default since 11.6) the second writer would fail instead of waiting.
  // Core's rules never rely on a transaction-long snapshot: they use atomic updates and locks.
  pool.pool.on("connection", (connection) => {
    connection.query("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED");
  });
  return drizzle(pool, { schema, mode: "default" });
}

export type MysqlDbClient = ReturnType<typeof createMysqlDbClient>;

const MIGRATIONS_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations-mysql");

/** True when the migrations folder has entries this database hasn't applied yet. */
async function hasPendingMigrations(db: MysqlDbClient, migrationsFolder: string): Promise<boolean> {
  const journal = JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
    entries: unknown[];
  };
  const [[table]] = (await db.execute(
    sql`SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '__drizzle_migrations'`,
  )) as unknown as [[{ n: number }]];
  if (!table!.n) return journal.entries.length > 0;
  const [[applied]] = (await db.execute(sql`SELECT COUNT(*) AS n FROM __drizzle_migrations`)) as unknown as [[{ n: number }]];
  return applied!.n < journal.entries.length;
}

/**
 * Brings the server database up to date: pending migrations run with the sync triggers dropped
 * (so a backfill is neither blocked nor logged), then the triggers are brought in line with the
 * columns. Run it from one server before others start serving the new version. The built server
 * (apps/server/scripts/build.mjs) carries its own copy of the migrations and passes that folder.
 */
export async function migrateMysql(db: MysqlDbClient, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  if (await hasPendingMigrations(db, migrationsFolder)) {
    await dropMysqlSyncTriggers(db);
    await migrate(db, { migrationsFolder });
  }
  await installMysqlSyncTriggers(db);
}

export { dropMysqlSyncTriggers, installMysqlSyncTriggers, repairStockTotals } from "./sync-triggers-mysql";
