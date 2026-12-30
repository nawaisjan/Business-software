import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { REBUILD_STOCK_TOTALS, WRONG_STOCK_TOTALS } from "./stock-totals";
import { SYNC_OWNERS, SYNC_TABLES } from "./sync-tables";

/**
 * MariaDB/MySQL (server) triggers for sync (plans/research/sync-engine.md), the counterpart of
 * sync-triggers.ts:
 * - every insert and update of a synced table adds a row to the change log (`sync_changes`) in
 *   the same transaction: the whole row for an insert; for an update the changed columns and
 *   their new values plus the edit stamps (none changed → no row). Blobs as hex;
 * - its `seq` is the business's counter (`sync_counters`) plus one. The counter row stays locked
 *   until the transaction commits, so one business's writes are serialized and `seq` order is
 *   commit order — a pull never skips a change that committed late;
 * - append-only tables refuse UPDATE and DELETE; synced tables refuse DELETE (maintenance —
 *   clearing a test database — sets `@bs_maintenance = 1` on its connection);
 * - a new stock_ledger row is also added to its ready total (`stock_totals`), after the counter is
 *   locked, so one business's totals are only ever changed by one transaction at a time.
 * Generated from the live columns at startup, so a new column is tracked automatically.
 */

type Db = MySql2Database<Record<string, unknown>>;

const PREFIX = "sync_";
const STAMPS = new Set(["id", "version", "updated_at", "updated_by"]);
const UPDATE_STAMPS = ["version", "updated_at", "updated_by"];
const NOW_MS = "ROUND(UNIX_TIMESTAMP(NOW(3)) * 1000)";

const ADD_TO_STOCK_TOTAL =
  "INSERT INTO stock_totals (item_id, warehouse_id, business_id, qty, value) " +
  "VALUES (NEW.item_id, NEW.warehouse_id, NEW.business_id, NEW.change_qty, NEW.value_delta) " +
  "ON DUPLICATE KEY UPDATE qty = ROUND(qty + NEW.change_qty, 3), value = value + NEW.value_delta;";

const q = (name: string) => `\`${name.replace(/`/g, "``")}\``;

interface Trigger {
  name: string;
  timing: "BEFORE" | "AFTER";
  event: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  body: string;
}

function triggersFor(table: string, kind: "editable" | "append", columns: { name: string; blob: boolean }[]): Trigger[] {
  const names = columns.map((c) => c.name);
  const value = (c: { name: string; blob: boolean }) => (c.blob ? `HEX(NEW.${q(c.name)})` : `NEW.${q(c.name)}`);
  const owner = SYNC_OWNERS[table as keyof typeof SYNC_OWNERS];
  const business =
    table === "businesses"
      ? "NEW.`id`"
      : names.includes("business_id")
        ? "NEW.`business_id`"
        : owner
          ? `(SELECT ${q("business_id")} FROM ${q(owner.table)} WHERE ${q("id")} = NEW.${q(owner.column)})`
          : null;
  if (!business) throw new Error(`Sync triggers: ${table} has no business_id and no owner in SYNC_OWNERS.`);
  const at = names.includes("updated_at") ? "NEW.`updated_at`" : names.includes("created_at") ? "NEW.`created_at`" : NOW_MS;
  /** Takes the next seq of business `b` (locking its counter) and logs the change. */
  const log = (op: string, changed: string, data: string) =>
    `IF b IS NOT NULL THEN ` +
    `INSERT INTO sync_counters (business_id, seq) VALUES (b, 1) ON DUPLICATE KEY UPDATE seq = seq + 1; ` +
    `SELECT seq INTO s FROM sync_counters WHERE business_id = b; ` +
    `INSERT INTO sync_changes (business_id, seq, table_name, row_id, op, changed, data, at, device_id) ` +
    `VALUES (b, s, '${table}', NEW.id, '${op}', ${changed}, ${data}, ${at}, NULL); END IF;`;
  const refuse = (event: "UPDATE" | "DELETE", message: string): Trigger => ({
    name: `${PREFIX}${table}_no_${event.toLowerCase()}`,
    timing: "BEFORE",
    event,
    table,
    body: `BEGIN IF @bs_maintenance IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${message}'; END IF; END`,
  });

  const wholeRow = `JSON_OBJECT(${columns.map((c) => `'${c.name}', ${value(c)}`).join(", ")})`;
  const triggers: Trigger[] = [
    {
      name: `${PREFIX}${table}_insert`,
      timing: "AFTER",
      event: "INSERT",
      table,
      body: `BEGIN DECLARE b CHAR(36); DECLARE s BIGINT; SET b = ${business}; ${log("insert", "NULL", wholeRow)} ${table === "stock_ledger" ? ADD_TO_STOCK_TOTAL : ""} END`,
    },
  ];
  if (kind === "append") {
    triggers.push(refuse("UPDATE", `${table} is append-only: add a correcting row instead`));
  } else {
    const stamps = UPDATE_STAMPS.filter((c) => names.includes(c));
    const checks = columns
      .filter((c) => !STAMPS.has(c.name))
      .map(
        (c) =>
          `IF NOT (OLD.${q(c.name)} <=> NEW.${q(c.name)}) THEN ` +
          `SET c = JSON_ARRAY_APPEND(c, '$', '${c.name}'); SET d = JSON_SET(d, '$.${c.name}', ${value(c)}); END IF;`,
      )
      .join(" ");
    triggers.push({
      name: `${PREFIX}${table}_update`,
      timing: "AFTER",
      event: "UPDATE",
      table,
      body:
        `BEGIN DECLARE b CHAR(36); DECLARE s BIGINT; DECLARE c LONGTEXT DEFAULT JSON_ARRAY(); ` +
        `DECLARE d LONGTEXT DEFAULT JSON_OBJECT(${stamps.map((c) => `'${c}', NEW.${q(c)}`).join(", ")}); ` +
        `${checks} IF JSON_LENGTH(c) > 0 THEN SET b = ${business}; ${log("update", "c", "d")} END IF; END`,
    });
  }
  triggers.push(refuse("DELETE", `${table} rows are synced and never deleted: void or archive instead`));
  return triggers;
}

async function rows<T>(db: Db, query: ReturnType<typeof sql>): Promise<T[]> {
  const [result] = (await db.execute(query)) as unknown as [T[]];
  return result;
}

/** Every sync trigger the current tables need. */
async function wantedTriggers(db: Db): Promise<Trigger[]> {
  const columns = await rows<{ t: string; c: string; type: string }>(
    db,
    sql`SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`,
  );
  const byTable = new Map<string, { name: string; blob: boolean }[]>();
  for (const { t, c, type } of columns) {
    const list = byTable.get(t) ?? [];
    list.push({ name: c, blob: /blob|binary/i.test(type) });
    byTable.set(t, list);
  }
  return Object.entries(SYNC_TABLES).flatMap(([table, kind]) => {
    if (kind === "local") return [];
    const cols = byTable.get(table);
    if (!cols) throw new Error(`Sync triggers: table ${table} doesn't exist.`);
    return triggersFor(table, kind, cols);
  });
}

async function existingTriggers(db: Db) {
  return rows<{ name: string; timing: string; event: string; table: string; body: string }>(
    db,
    sql`SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event,
               EVENT_OBJECT_TABLE AS \`table\`, ACTION_STATEMENT AS body
        FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME LIKE 'sync\\_%'`,
  );
}

/** Removes every sync trigger (migrations run without them, so a backfill is neither blocked nor logged). */
export async function dropMysqlSyncTriggers(db: Db): Promise<void> {
  for (const { name } of await existingTriggers(db)) await db.execute(sql.raw(`DROP TRIGGER IF EXISTS ${q(name)}`));
}

/**
 * Puts ready stock totals that don't match the ledger right, and returns the shops they were wrong
 * for. Safe while shops sell: the check is one statement (one moment in time), and a shop's
 * totals are made again holding its counter, which every write to that shop waits for.
 */
export async function repairStockTotals(db: Db): Promise<string[]> {
  const wrong = await rows<{ business_id: string }>(db, sql.raw(WRONG_STOCK_TOTALS));
  for (const { business_id: businessId } of wrong) {
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`INSERT INTO sync_counters (business_id, seq) VALUES (${businessId}, 0) ON DUPLICATE KEY UPDATE seq = seq`,
      );
      await tx.execute(sql`SELECT seq FROM sync_counters WHERE business_id = ${businessId} FOR UPDATE`);
      for (const statement of REBUILD_STOCK_TOTALS) {
        const [before, after] = statement.split("?") as [string, string];
        await tx.execute(sql`${sql.raw(before)}${businessId}${sql.raw(after)}`);
      }
    });
  }
  return wrong.map((w) => w.business_id);
}

/**
 * Brings the sync triggers in line with the current columns, then the totals they keep in line
 * with the ledger. Only triggers that differ are replaced, so restarting a server while another
 * one is serving never opens a gap.
 */
export async function installMysqlSyncTriggers(db: Db): Promise<void> {
  const wanted = await wantedTriggers(db);
  const existing = new Map((await existingTriggers(db)).map((t) => [t.name, t]));
  for (const t of wanted) {
    const have = existing.get(t.name);
    existing.delete(t.name);
    if (have && have.timing === t.timing && have.event === t.event && have.table === t.table && have.body === t.body) continue;
    if (have) await db.execute(sql.raw(`DROP TRIGGER ${q(t.name)}`));
    await db.execute(sql.raw(`CREATE TRIGGER ${q(t.name)} ${t.timing} ${t.event} ON ${q(t.table)} FOR EACH ROW ${t.body}`));
  }
  // Triggers of tables that are no longer synced.
  for (const name of existing.keys()) await db.execute(sql.raw(`DROP TRIGGER ${q(name)}`));
  await repairStockTotals(db);
}
