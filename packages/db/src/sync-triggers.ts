import type Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { REBUILD_STOCK_TOTALS, WRONG_STOCK_TOTALS } from "./stock-totals";
import { SYNC_TABLES } from "./sync-tables";

/**
 * SQLite (desktop) triggers for sync (plans/research/sync-ready-data.md):
 * - every insert and update of a synced table adds an outbox row (`sync_queue`) in the same
 *   transaction, with the data it produced: the whole row for an insert; for an update the
 *   names and new values of the columns that changed, plus the edit stamps (none changed → no
 *   row). Blobs are hex. Each row also records how far this device had pulled (`seen_seq`).
 *   Only once the shop is online (`sync_state.queueing`): until then nothing would send them;
 * - append-only tables refuse UPDATE and DELETE; synced tables refuse DELETE;
 * - a new stock_ledger row is also added to its ready total (`stock_totals`).
 * Generated from the live columns, so a new column is tracked without anyone remembering to.
 */

/** Columns that change on every edit, so they say nothing about what was edited. */
const STAMPS = new Set(["id", "version", "updated_at", "updated_by"]);
/** Stamps sent with every update, so the receiver records who changed the row and when. */
const UPDATE_STAMPS = ["version", "updated_at", "updated_by"];
const NOW_MS = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const SEEN_SEQ = "(SELECT pulled_seq FROM sync_state WHERE id = 1)";
const QUEUEING = "(SELECT queueing FROM sync_state WHERE id = 1)";
const PREFIX = "sync_";
const ADD_TO_STOCK_TOTAL =
  "INSERT INTO stock_totals (item_id, warehouse_id, business_id, qty, value) " +
  "VALUES (NEW.item_id, NEW.warehouse_id, NEW.business_id, NEW.change_qty, NEW.value_delta) " +
  "ON CONFLICT (item_id, warehouse_id, business_id) DO UPDATE SET qty = ROUND(qty + excluded.qty, 3), value = value + excluded.value;";

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

function columnsOf(sqlite: Database.Database, table: string) {
  const info = sqlite.pragma(`table_info(${quote(table)})`) as { name: string; type: string }[];
  if (!info.length) throw new Error(`Sync triggers: table ${table} doesn't exist.`);
  return {
    columns: info.map((c) => c.name),
    blobs: new Set(info.filter((c) => c.type.toLowerCase() === "blob").map((c) => c.name)),
  };
}

/** SQL for one row of `table` (named `row` in the query) as the outbox's JSON: every column, blobs as hex. */
export function rowJson(sqlite: Database.Database, table: string, row = "NEW"): string {
  const { columns, blobs } = columnsOf(sqlite, table);
  const value = (c: string) =>
    blobs.has(c) ? `CASE WHEN ${row}.${quote(c)} IS NULL THEN NULL ELSE hex(${row}.${quote(c)}) END` : `${row}.${quote(c)}`;
  return `(SELECT json_group_object(c, v) FROM (${columns.map((c) => `SELECT '${c}' AS c, ${value(c)} AS v`).join(" UNION ALL ")}))`;
}

function triggersFor(sqlite: Database.Database, table: string, kind: "editable" | "append"): string[] {
  const t = quote(table);
  const { columns, blobs } = columnsOf(sqlite, table);
  /** A column's new value as JSON can hold it (blobs as hex). */
  const value = (c: string) =>
    blobs.has(c) ? `CASE WHEN NEW.${quote(c)} IS NULL THEN NULL ELSE hex(NEW.${quote(c)}) END` : `NEW.${quote(c)}`;
  const pick = (c: string, where = "") => `SELECT '${c}' AS c, ${value(c)} AS v${where}`;
  const changedWhere = (c: string) => ` WHERE OLD.${quote(c)} IS NOT NEW.${quote(c)}`;
  const enqueue = (op: string, changed: string, data: string) =>
    `INSERT INTO sync_queue (table_name, row_id, op, changed, data, seen_seq, created_at) ` +
    `VALUES ('${table}', NEW.id, '${op}', ${changed}, ${data}, ${SEEN_SEQ}, ${NOW_MS})`;
  const refuse = (what: string, message: string) =>
    `CREATE TRIGGER ${PREFIX}${table}_no_${what} BEFORE ${what.toUpperCase()} ON ${t} BEGIN SELECT RAISE(ABORT, '${message}'); END`;

  const wholeRow = rowJson(sqlite, table);
  const triggers = [
    `CREATE TRIGGER ${PREFIX}${table}_insert AFTER INSERT ON ${t} WHEN ${QUEUEING} BEGIN ${enqueue("insert", "NULL", wholeRow)}; END`,
  ];
  if (table === "stock_ledger")
    triggers.push(`CREATE TRIGGER ${PREFIX}${table}_total AFTER INSERT ON ${t} BEGIN ${ADD_TO_STOCK_TOTAL} END`);
  if (kind === "append") {
    triggers.push(refuse("update", `${table} is append-only: add a correcting row instead`));
  } else {
    const edited = columns.filter((c) => !STAMPS.has(c));
    const changed = `(SELECT json_group_array(c) FROM (${edited.map((c) => `SELECT '${c}' AS c${changedWhere(c)}`).join(" UNION ALL ")}))`;
    const data =
      `(SELECT json_group_object(c, v) FROM (` +
      [
        ...edited.map((c) => pick(c, changedWhere(c))),
        ...UPDATE_STAMPS.filter((c) => columns.includes(c)).map((c) => pick(c)),
      ].join(" UNION ALL ") +
      `))`;
    triggers.push(
      `CREATE TRIGGER ${PREFIX}${table}_update AFTER UPDATE ON ${t} WHEN ${QUEUEING} BEGIN ` +
        `INSERT INTO sync_queue (table_name, row_id, op, changed, data, seen_seq, created_at) ` +
        `SELECT '${table}', NEW.id, 'update', changed, ${data}, ${SEEN_SEQ}, ${NOW_MS} FROM (SELECT ${changed} AS changed) WHERE changed <> '[]'; END`,
    );
  }
  triggers.push(refuse("delete", `${table} rows are synced and never deleted: void or archive instead`));
  return triggers;
}

/** Removes every sync trigger (migrations run without them, so a backfill is neither blocked nor queued). */
export function dropSyncTriggers(sqlite: Database.Database): void {
  const names = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE ? ESCAPE '!'")
    .all(`${PREFIX.replace("_", "!_")}%`) as { name: string }[];
  for (const { name } of names) sqlite.exec(`DROP TRIGGER ${quote(name)}`);
}

/** Puts ready stock totals that don't match the ledger right (rows written without the triggers, an edited file). */
function repairStockTotals(sqlite: Database.Database): void {
  const wrong = sqlite.prepare(WRONG_STOCK_TOTALS).pluck().all() as string[];
  for (const businessId of wrong) for (const statement of REBUILD_STOCK_TOTALS) sqlite.prepare(statement).run(businessId);
}

/** (Re)creates the sync triggers from the current columns and checks the totals they keep, in one transaction. */
export function installSyncTriggers(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    dropSyncTriggers(sqlite);
    for (const [table, kind] of Object.entries(SYNC_TABLES)) {
      if (kind === "local") continue;
      for (const statement of triggersFor(sqlite, table, kind)) sqlite.exec(statement);
    }
    repairStockTotals(sqlite);
  })();
}

/** From here on every write goes into the outbox: call it in the transaction that makes this till part of a shop online. */
export function startQueueing(sqlite: Database.Database): void {
  sqlite.exec("UPDATE sync_state SET queueing = 1 WHERE id = 1");
}

/**
 * A shop that worked offline goes online (plans/research/sync-engine.md, B5): its outbox is
 * replaced by every current row of every synced table, once, parents first and oldest first, so
 * the normal push uploads the whole shop (resumable; writes made meanwhile queue after it). Each
 * row carries when it was last edited, so on a server that already has it the later edit wins.
 * From here on every write is queued (`sync_state.queueing`).
 * Returns how many rows were queued.
 */
export function queueWholeShop(sqlite: Database.Database): number {
  return sqlite.transaction(() => {
    sqlite.exec("DELETE FROM sync_queue");
    startQueueing(sqlite);
    let queued = 0;
    for (const [table, kind] of Object.entries(SYNC_TABLES)) {
      if (kind === "local") continue;
      const { columns } = columnsOf(sqlite, table);
      const order = columns.includes("created_at") ? "row.created_at, row.id" : "row.id";
      const at = columns.includes("updated_at") ? "row.updated_at" : NOW_MS;
      queued += sqlite
        .prepare(
          `INSERT INTO sync_queue (table_name, row_id, op, changed, data, seen_seq, created_at) ` +
            `SELECT '${table}', row.id, 'insert', NULL, ${rowJson(sqlite, table, "row")}, 0, ${at} FROM ${quote(table)} row ORDER BY ${order}`,
        )
        .run().changes;
    }
    return queued;
  })();
}

/** Brings a SQLite database up to date: migrations (without the sync triggers), then the triggers. */
export function migrateSqlite(sqlite: Database.Database, migrationsFolder: string): void {
  dropSyncTriggers(sqlite);
  migrate(drizzle(sqlite), { migrationsFolder });
  installSyncTriggers(sqlite);
}
