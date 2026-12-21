import type Database from "better-sqlite3";
import { SYNC_TABLES, queueWholeShop, rowJson, startQueueing, type DbClient } from "@business-suite/db";
import { NUMBERED_TABLES, parseDocumentNumber, skipUsedNumber, withTransaction } from "@business-suite/core";
import {
  CHECKED_TOTALS,
  SYNC_PATHS,
  UNCHECKED_TABLES,
  fingerprintDifferences,
  type CheckResponse,
  type Fingerprint,
  type GoOnlineRequest,
  type Change,
  type Cursor,
  type PullResponse,
  type PushEntry,
  type PushResponse,
  type RowData,
  type SnapshotResponse,
  type StatusResponse,
  type SyncTransport,
} from "./protocol";

/**
 * The till's side of sync (plans/research/sync-engine.md), on its SQLite database:
 * - push: replays the outbox (`sync_queue`) to the server in write order, then drops what was applied;
 * - pull: applies the business's changes from the server in commit order;
 * - bootstrap: a new till's first sync (a snapshot of every table, then the changes since);
 * - a till or a server put back from an older backup: startNewOutbox and sendShopAgain.
 * Rows applied from the server never re-enter the outbox, and never overwrite a field this till
 * has changed but not pushed yet (the server judges that edit when it arrives).
 */

/** Edit stamps: a till that is ahead (unpushed edits) keeps its own. */
const STAMPS = ["version", "updated_at", "updated_by"];

interface TableInfo {
  columns: Set<string>;
  blobs: Set<string>;
}

const tableInfo = new WeakMap<Database.Database, Map<string, TableInfo>>();

function infoOf(sqlite: Database.Database, table: string): TableInfo {
  let tables = tableInfo.get(sqlite);
  if (!tables) tableInfo.set(sqlite, (tables = new Map()));
  let info = tables.get(table);
  if (!info) {
    const columns = sqlite.pragma(`table_info("${table}")`) as { name: string; type: string }[];
    info = {
      columns: new Set(columns.map((c) => c.name)),
      blobs: new Set(columns.filter((c) => c.type.toLowerCase() === "blob").map((c) => c.name)),
    };
    tables.set(table, info);
  }
  return info;
}

/** A JSON value as SQLite stores it: blobs from hex, booleans as 0/1. */
function decode(value: unknown, blob: boolean): unknown {
  if (value == null) return null;
  if (blob && typeof value === "string") return Buffer.from(value, "hex");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

const key = (table: string, rowId: string) => `${table}:${rowId}`;

/** Fields with an edit still waiting in the outbox, per row ("all" for a row not pushed yet). */
function pendingFields(sqlite: Database.Database): Map<string, Set<string> | "all"> {
  const pending = new Map<string, Set<string> | "all">();
  const rows = sqlite.prepare("SELECT table_name AS t, row_id AS r, op, changed FROM sync_queue").all() as {
    t: string;
    r: string;
    op: string;
    changed: string | null;
  }[];
  for (const { t, r, op, changed } of rows) {
    const k = key(t, r);
    const have = pending.get(k);
    if (op === "insert" || have === "all") {
      pending.set(k, "all");
      continue;
    }
    const fields = have ?? new Set<string>();
    for (const f of JSON.parse(changed ?? "[]") as string[]) fields.add(f);
    pending.set(k, fields);
  }
  return pending;
}

function applyChange(sqlite: Database.Database, change: Omit<Change, "seq">, pending: Map<string, Set<string> | "all">): void {
  const kind = SYNC_TABLES[change.table as keyof typeof SYNC_TABLES];
  if (!kind || kind === "local")
    throw new Error(`Sync: the server sent a row of "${change.table}", which this till doesn't sync.`);
  const { columns, blobs } = infoOf(sqlite, change.table);
  // Columns this version doesn't have yet (the server is newer) are left out.
  const values = Object.entries(change.data)
    .filter(([c]) => columns.has(c))
    .map(([c, v]) => [c, decode(v, blobs.has(c))] as const);
  const t = `"${change.table}"`;
  const insert = (verb: string) =>
    sqlite
      .prepare(`${verb} INTO ${t} (${values.map(([c]) => `"${c}"`).join(", ")}) VALUES (${values.map(() => "?").join(", ")})`)
      .run(...values.map(([, v]) => v));

  if (kind === "append") {
    insert("INSERT OR IGNORE");
    return;
  }
  const exists = sqlite.prepare(`SELECT 1 FROM ${t} WHERE id = ?`).get(change.rowId);
  if (!exists) {
    // An update of a row this till never had can't be applied on its own; its insert brings it.
    if (change.op === "insert") insert("INSERT");
    return;
  }
  const mine = pending.get(key(change.table, change.rowId));
  if (mine === "all") return;
  const set = values.filter(([c]) => c !== "id" && !mine?.has(c) && !(mine?.size && STAMPS.includes(c)));
  if (!set.length) return;
  sqlite
    .prepare(`UPDATE ${t} SET ${set.map(([c]) => `"${c}" = ?`).join(", ")} WHERE id = ?`)
    .run(...set.map(([, v]) => v), change.rowId);
}

/** This till's own documents coming back from the server (after a restore): its next numbers go on after them. */
async function skipOwnNumbers(db: DbClient, changes: Omit<Change, "seq">[]): Promise<void> {
  const numbered = changes.filter((c) => c.op === "insert" && c.table in NUMBERED_TABLES);
  if (!numbered.length) return;
  const own = (db.$client as Database.Database)
    .prepare("SELECT code FROM devices JOIN this_device ON this_device.device_id = devices.id")
    .get() as { code: string } | undefined;
  for (const { table, data } of numbered) {
    const { column, docType } = NUMBERED_TABLES[table]!;
    const number = parseDocumentNumber(String(data[column]), docType);
    if (number && number.deviceCode === own?.code)
      await skipUsedNumber(db, { businessId: String(data.business_id), docType, ...number });
  }
}

/**
 * Applies rows from the server in one transaction: `before` runs first (e.g. dropping pushed
 * entries), the outbox rows the writes create are removed, `after` runs last (e.g. moving the cursor).
 */
async function applyFromServer(
  db: DbClient,
  changes: Omit<Change, "seq">[],
  hooks: { before?: (sqlite: Database.Database) => void; after?: (sqlite: Database.Database) => void } = {},
): Promise<void> {
  const sqlite = db.$client as Database.Database;
  await withTransaction(db, async () => {
    hooks.before?.(sqlite);
    const { last } = sqlite.prepare("SELECT COALESCE(MAX(seq), 0) AS last FROM sync_queue").get() as { last: number };
    const pending = pendingFields(sqlite);
    for (const change of changes) applyChange(sqlite, change, pending);
    sqlite.prepare("DELETE FROM sync_queue WHERE seq > ?").run(last);
    await skipOwnNumbers(db, changes);
    hooks.after?.(sqlite);
  });
}

export interface PushOptions {
  /** Most entries per request. */
  limit?: number;
  /** Stop adding entries once a request's data is about this big (images make entries large). */
  maxBytes?: number;
}

/** Sends one batch of the outbox. Returns how many entries the server took (0: nothing to send). */
export async function pushOnce(db: DbClient, send: SyncTransport, options: PushOptions = {}): Promise<number> {
  const sqlite = db.$client as Database.Database;
  const rows = sqlite
    .prepare("SELECT seq, table_name, row_id, op, changed, data, seen_seq, created_at FROM sync_queue ORDER BY seq LIMIT ?")
    .all(options.limit ?? 500) as {
    seq: number;
    table_name: string;
    row_id: string;
    op: "insert" | "update";
    changed: string | null;
    data: string;
    seen_seq: number;
    created_at: number;
  }[];
  const maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
  const entries: PushEntry[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (entries.length && bytes + row.data.length > maxBytes) break;
    bytes += row.data.length;
    entries.push({
      seq: row.seq,
      table: row.table_name,
      rowId: row.row_id,
      op: row.op,
      changed: row.changed ? (JSON.parse(row.changed) as string[]) : null,
      data: JSON.parse(row.data) as RowData,
      at: row.created_at,
      seen: row.seen_seq,
    });
  }
  if (!entries.length) return 0;

  const reply = await send<PushResponse>(SYNC_PATHS.push, { deviceTime: Date.now(), entries, ...cursorOf(db) });
  if (reply.restored) {
    await sendShopAgain(db);
    return pushOnce(db, send, options);
  }
  // The server had more from this till than it ever wrote: an older copy of its file was put back
  // by hand, and the server took these for the ones it already has. They go again, after those.
  if (reply.acked > lastWritten(sqlite)) {
    await withTransaction(db, async () => {
      sqlite.prepare("UPDATE sync_queue SET seq = seq + ?").run(reply.acked);
      sqlite.prepare("UPDATE sqlite_sequence SET seq = seq + ? WHERE name = 'sync_queue'").run(reply.acked);
    });
    return pushOnce(db, send, options);
  }
  if (!(reply.acked >= entries[0]!.seq)) throw new Error("Sync: the server didn't accept the changes.");
  // The server's values for fields where a later edit elsewhere won.
  await applyFromServer(
    db,
    reply.rejected.map((r) => ({ table: r.table, rowId: r.rowId, op: "update" as const, data: r.values })),
    { before: (s) => s.prepare("DELETE FROM sync_queue WHERE seq <= ?").run(reply.acked) },
  );
  return entries.filter((e) => e.seq <= reply.acked).length;
}

/** The number of the last outbox entry this till wrote (sent ones included). */
function lastWritten(sqlite: Database.Database): number {
  const row = sqlite.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'sync_queue'").get() as { seq: number } | undefined;
  return row?.seq ?? 0;
}

/** The last server change applied on this till. */
function cursorOf(db: DbClient): Cursor {
  return (db.$client as Database.Database)
    .prepare("SELECT pulled_seq AS after, pulled_row_id AS lastRow FROM sync_state WHERE id = 1")
    .get() as Cursor;
}

function moveCursor(sqlite: Database.Database, seq: number, lastRow: string | null): void {
  sqlite.prepare("UPDATE sync_state SET pulled_seq = ?, pulled_row_id = ? WHERE id = 1").run(seq, lastRow);
}

/**
 * This till's data was just put back from an older backup. The server skips outbox numbers it has
 * already had from this till, so what is written from now on is numbered after anything written
 * before (microseconds: more than any till can write). Entries the backup still had keep their
 * numbers, so the ones sent since the backup are skipped, as they should be. Runs before the first write.
 */
export function startNewOutbox(db: DbClient): void {
  const sqlite = db.$client as Database.Database;
  const seq = Math.max(lastWritten(sqlite), Date.now() * 1000);
  sqlite.transaction(() => {
    sqlite.prepare("DELETE FROM sqlite_sequence WHERE name = 'sync_queue'").run();
    sqlite.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('sync_queue', ?)").run(seq);
  })();
}

/**
 * The server was put back from an older backup: it misses changes this till had sent or received.
 * Every row goes up again (the server keeps what it has where that is newer), and with the cursor
 * back at 0 the next pull downloads the shop's current rows.
 */
async function sendShopAgain(db: DbClient): Promise<void> {
  await withTransaction(db, async () => {
    const sqlite = db.$client as Database.Database;
    queueWholeShop(sqlite);
    moveCursor(sqlite, 0, null);
  });
}

/** Applies one page of the server's changes. `restored`: the server was put back from a backup, and the shop is queued for it. */
export async function pullOnce(
  db: DbClient,
  send: SyncTransport,
  limit = 500,
): Promise<{ applied: number; more: boolean; restored?: true }> {
  const reply = await send<PullResponse>(SYNC_PATHS.pull, { ...cursorOf(db), limit });
  if (reply.restored) {
    await sendShopAgain(db);
    return { applied: 0, more: false, restored: true };
  }
  const last = reply.changes.at(-1);
  if (last) await applyFromServer(db, reply.changes, { after: (s) => moveCursor(s, last.seq, last.rowId) });
  return { applied: reply.changes.length, more: reply.more };
}

/**
 * One sync: everything in the outbox up, then everything new down. A till at the very start of the
 * change log (after its first upload, or a server put back from a backup) downloads the shop's
 * current rows instead of replaying its whole history.
 */
export async function syncNow(db: DbClient, send: SyncTransport, options: PushOptions & { pullLimit?: number } = {}) {
  // Online, but writes weren't being queued: it closed while going online, or its data was put back
  // from a backup made before that. Every row goes up; the server keeps what it already has.
  if (!isQueueing(db)) await withTransaction(db, async () => startFirstUpload(db));
  let pushed = 0;
  let pulled = 0;
  for (let again = true; again;) {
    for (let n; (n = await pushOnce(db, send, options));) pushed += n;
    if (cursorOf(db).after === 0) pulled += await downloadShop(db, send);
    for (let more = true; more;) {
      const page = await pullOnce(db, send, options.pullLimit);
      pulled += page.applied;
      more = page.more;
      again = !!page.restored;
    }
  }
  return { pushed, pulled };
}

/** Synced tables, parents before children (the registry's order; a test checks it). */
const SYNCED_IN_ORDER = Object.entries(SYNC_TABLES)
  .filter(([, kind]) => kind !== "local")
  .map(([table]) => table);

/** SQLite ignores this setting inside a transaction, so it waits for the app's own to finish. */
async function setForeignKeys(sqlite: Database.Database, on: boolean): Promise<void> {
  while (sqlite.inTransaction) await new Promise((r) => setImmediate(r));
  sqlite.pragma(`foreign_keys = ${on ? "ON" : "OFF"}`);
}

/**
 * Every table's current rows from the server, then the cursor moves to where the download started
 * (`last` runs with it). Foreign keys are off meanwhile: pages of one table can point at rows of a
 * later page. Safe to run again if it was interrupted: applying a row twice changes nothing.
 */
async function downloadShop(
  db: DbClient,
  send: SyncTransport,
  options: {
    pageSize?: number;
    onProgress?: (done: number, total: number) => void;
    last?: (sqlite: Database.Database) => void;
  } = {},
): Promise<number> {
  const sqlite = db.$client as Database.Database;
  const { seq, lastRow } = await send<StatusResponse>(SYNC_PATHS.status, {});
  let rows = 0;
  await setForeignKeys(sqlite, false);
  try {
    for (const [index, table] of SYNCED_IN_ORDER.entries()) {
      options.onProgress?.(index, SYNCED_IN_ORDER.length);
      let afterId: string | undefined;
      for (let more = true; more;) {
        const page = await send<SnapshotResponse>(SYNC_PATHS.snapshot, { table, afterId, limit: options.pageSize ?? 500 });
        await applyFromServer(
          db,
          page.rows.map((row) => ({ table, rowId: String(row.id), op: "insert" as const, data: row })),
        );
        rows += page.rows.length;
        afterId = page.rows.at(-1)?.id as string | undefined;
        more = page.more;
      }
    }
    await withTransaction(db, async () => {
      moveCursor(sqlite, seq, lastRow ?? null);
      options.last?.(sqlite);
    });
  } finally {
    await setForeignKeys(sqlite, true);
  }
  return rows;
}

/**
 * A new till's first sync: every table's current rows, then the changes made meanwhile; foreign
 * keys are checked once at the end. Interrupted, it runs again: a download that had finished isn't
 * repeated, only what came after it.
 */
export async function bootstrap(
  db: DbClient,
  send: SyncTransport,
  deviceId: string,
  pageSize = 500,
  /** After each table: how many of the tables have arrived. */
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const sqlite = db.$client as Database.Database;
  const already = sqlite.prepare("SELECT device_id AS id FROM this_device").get() as { id: string } | undefined;
  if (already && already.id !== deviceId) throw new Error("This till is already set up.");
  if (!already) {
    const last = (s: Database.Database) => {
      s.prepare("INSERT INTO this_device (device_id) VALUES (?)").run(deviceId);
      startQueueing(s);
    };
    await downloadShop(db, send, { pageSize, onProgress, last });
  }
  for (let more = true; more;) more = (await pullOnce(db, send, pageSize)).more;
  const broken = sqlite.pragma("foreign_key_check") as { table: string }[];
  if (broken.length)
    throw new Error(`Sync: ${broken.length} rows point at rows that didn't arrive (first in ${broken[0]!.table}).`);
}

/**
 * Going online (B5), the till's side. The rows the server needs first: the business, its branches,
 * this till and the owner going online, as the outbox would carry them.
 */
export function goOnlineRows(db: DbClient, deviceId: string, ownerId: string): GoOnlineRequest["rows"] {
  const sqlite = db.$client as Database.Database;
  const rows = (table: GoOnlineRequest["rows"][number]["table"], where = "1 = 1", ...params: string[]) =>
    (
      sqlite.prepare(`SELECT ${rowJson(sqlite, table, "row")} AS data FROM "${table}" row WHERE ${where}`).all(...params) as {
        data: string;
      }[]
    ).map((r) => ({ table, data: JSON.parse(r.data) as RowData }));
  return [
    ...rows("businesses"),
    ...rows("branches"),
    ...rows("devices", "row.id = ?", deviceId),
    ...rows("users", "row.id = ?", ownerId),
  ];
}

/** After the server took the first rows: every row of the shop is queued once for the normal push. */
export function startFirstUpload(db: DbClient): number {
  return queueWholeShop(db.$client as Database.Database);
}

/** Whether this till's writes go into the outbox (sync_state.queueing). */
function isQueueing(db: DbClient): boolean {
  return !!(db.$client as Database.Database).prepare("SELECT queueing FROM sync_state WHERE id = 1").pluck().get();
}

/** Rows still waiting to be sent. */
export function waitingCount(db: DbClient): number {
  return ((db.$client as Database.Database).prepare("SELECT COUNT(*) AS n FROM sync_queue").get() as { n: number }).n;
}

/** This till's row counts and ledger totals (the same sums the server takes). */
export function localFingerprint(db: DbClient): Fingerprint {
  const sqlite = db.$client as Database.Database;
  const out: Fingerprint = {};
  for (const table of SYNCED_IN_ORDER) {
    if (UNCHECKED_TABLES.has(table)) continue;
    const total = CHECKED_TOTALS[table];
    const row = sqlite
      .prepare(`SELECT COUNT(*) AS n, ${total ? `COALESCE(${total}, 0)` : "0"} AS total FROM "${table}"`)
      .get() as { n: number; total: number };
    out[table] = row.n;
    if (total) out[`${table} total`] = row.total;
  }
  return out;
}

/**
 * Whether the server holds exactly this shop: [] when it matches, else what differs. Only
 * meaningful with nothing waiting to be sent (call after a sync that emptied the outbox).
 */
export async function differencesOnline(db: DbClient, send: SyncTransport): Promise<string[]> {
  const { fingerprint } = await send<CheckResponse>(SYNC_PATHS.check, {});
  return fingerprintDifferences(localFingerprint(db), fingerprint);
}
