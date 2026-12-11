import { AsyncLocalStorage } from "node:async_hooks";
import { entityKind, eq, sql } from "drizzle-orm";
import type { MySqlDatabase } from "drizzle-orm/mysql-core";
import type { AnySQLiteColumn, SQLiteTableWithColumns } from "drizzle-orm/sqlite-core";
import type { DbClient } from "@business-suite/db";

/**
 * The database handle every core function takes — a client, or the same handle inside
 * `withTransaction`. Core only ever awaits queries (no `.get()/.all()/.run()`, no
 * `.returning()`), so the same code runs on SQLite (desktop) and MariaDB (server, Phase 3).
 */
export type Db = DbClient;

interface ActiveTransaction {
  connection: object;
  depth: number;
}

/** The transaction the current async call chain is inside (so nesting is told apart from concurrency). */
const current = new AsyncLocalStorage<ActiveTransaction>();
/** Per connection: the tail of the queue of top-level transactions waiting to run. */
const queues = new WeakMap<object, Promise<unknown>>();

/**
 * Runs `fn` in one transaction: everything commits together, or nothing does.
 * - Called inside another transaction (same call chain) → a savepoint, so a core function
 *   works on its own or as part of a bigger operation.
 * - Called concurrently (e.g. two requests, or Promise.all) → queued, so transactions on one
 *   connection never interleave.
 * Inside `fn`, await only database calls — never files, network or timers — so the
 * connection is never held while waiting on something else.
 */
export async function withTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  // MariaDB/MySQL (server): the driver's own transactions — called on a transaction it becomes
  // a savepoint, and the pool gives concurrent requests their own connections.
  if (isMysql(db)) {
    return (db as unknown as MySqlDatabase<never, never>).transaction((tx) => fn(tx as unknown as Db));
  }
  const connection = db.$client;
  const active = current.getStore();
  if (active && active.connection === connection) {
    const savepoint = `sp_${active.depth}`;
    db.run(sql.raw(`SAVEPOINT ${savepoint}`));
    try {
      const result = await current.run({ connection, depth: active.depth + 1 }, () => fn(db));
      db.run(sql.raw(`RELEASE ${savepoint}`));
      return result;
    } catch (error) {
      db.run(sql.raw(`ROLLBACK TO ${savepoint}`));
      db.run(sql.raw(`RELEASE ${savepoint}`));
      throw error;
    }
  }

  const previous = queues.get(connection) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      db.run(sql.raw("BEGIN IMMEDIATE"));
      try {
        const result = await current.run({ connection, depth: 1 }, () => fn(db));
        db.run(sql.raw("COMMIT"));
        return result;
      } catch (error) {
        db.run(sql.raw("ROLLBACK"));
        throw error;
      }
    });
  queues.set(connection, run);
  return run;
}

type TableWithId = SQLiteTableWithColumns<any> & { id: AnySQLiteColumn };

/**
 * Inserts one row and returns it as stored (defaults filled in). Instead of `.returning()`
 * (which MySQL lacks): IDs are generated here, so the row is read back by its id.
 */
export async function insertRow<T extends TableWithId>(db: Db, table: T, values: T["$inferInsert"]): Promise<T["$inferSelect"]> {
  const id = (values as { id?: string }).id ?? crypto.randomUUID();
  await db.insert(table).values({ ...values, id });
  return readRow(db, table, id);
}

/**
 * Inserts a row, or updates `set` on the row that already has the same unique key
 * (`target`: the columns of a unique index on the table).
 */
export async function upsertRow<T extends TableWithId>(
  db: Db,
  table: T,
  values: T["$inferInsert"],
  target: AnySQLiteColumn[],
  set: Partial<T["$inferInsert"]>,
): Promise<void> {
  const insert = db.insert(table).values({ ...values, id: (values as { id?: string }).id ?? crypto.randomUUID() });
  if (isMysql(db)) {
    await (insert as unknown as { onDuplicateKeyUpdate: (c: { set: unknown }) => Promise<unknown> }).onDuplicateKeyUpdate({ set });
  } else {
    await insert.onConflictDoUpdate({ target, set });
  }
}

/** Which database a handle talks to (the server's MariaDB, or the desktop's SQLite). */
export function isMysql(db: Db): boolean {
  // Drizzle tags its classes with an entity kind; reading it avoids bundling the MySQL dialect
  // into the desktop app just for this check.
  const dialect = (db as unknown as { dialect?: { constructor: { [entityKind]?: string } } }).dialect;
  return dialect?.constructor[entityKind] === "MySqlDialect";
}

/** Updates one row by id and returns it as stored. */
export async function updateRow<T extends TableWithId>(db: Db, table: T, id: string, set: Partial<T["$inferInsert"]>): Promise<T["$inferSelect"]> {
  await db.update(table).set(set).where(eq(table.id, id));
  return readRow(db, table, id);
}

async function readRow<T extends TableWithId>(db: Db, table: T, id: string): Promise<T["$inferSelect"]> {
  const [row] = await db
    .select()
    .from(table as SQLiteTableWithColumns<never>)
    .where(eq(table.id, id))
    .limit(1);
  if (!row) throw new Error("The row wasn't saved.");
  return row as T["$inferSelect"];
}
