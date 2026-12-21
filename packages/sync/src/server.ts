import { isDeepStrictEqual } from "node:util";
import { sql, type SQL } from "drizzle-orm";
import { SYNC_OWNERS, SYNC_TABLES } from "@business-suite/db";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import {
  NUMBERED_TABLES,
  parseDocumentNumber,
  recordAudit,
  skipUsedNumber,
  withTransaction,
  type Db,
} from "@business-suite/core";
import {
  CHECKED_TOTALS,
  UNCHECKED_TABLES,
  type Change,
  type Cursor,
  type Fingerprint,
  type PullResponse,
  type PushEntry,
  type PushRequest,
  type PushResponse,
  type RejectedFields,
  type RowData,
  type SnapshotResponse,
  type StatusResponse,
} from "./protocol";
import { noteSameEdit, noteSameRow } from "./same-work";

/**
 * The server's side of sync (plans/research/sync-engine.md), on MariaDB. The change log itself is
 * written by triggers (packages/db/src/sync-triggers-mysql.ts), for pushes and web writes alike.
 * Push checks every row against the device's business before applying it; a batch with any bad
 * row is refused whole.
 */

/** A push the server refuses (bad table, column, business…): the till must not retry it as is. */
export class SyncRefusedError extends Error {}

/** The device a sync call comes from (its token fixes the business). */
export interface SyncDevice {
  businessId: string;
  deviceId: string;
  deviceCode: string;
}

const STAMPS = new Set(["id", "version", "updated_at", "updated_by"]);

type Kind = (typeof SYNC_TABLES)[keyof typeof SYNC_TABLES];
const kindOf = (table: string): Kind | undefined => SYNC_TABLES[table as keyof typeof SYNC_TABLES];
const ownerOf = (table: string) =>
  SYNC_OWNERS[table as keyof typeof SYNC_OWNERS] as { column: string; table: string } | undefined;

async function query<T>(db: MysqlDbClient, q: SQL): Promise<T[]> {
  const [rows] = (await db.execute(q)) as unknown as [T[]];
  return rows;
}

interface TableInfo {
  columns: Set<string>;
  blobs: Set<string>;
}

const columnCache = new WeakMap<object, Promise<Map<string, TableInfo>>>();

/** The server's columns per table (read once: they only change with a migration, i.e. a restart). */
function tablesOf(db: MysqlDbClient): Promise<Map<string, TableInfo>> {
  const key = db.$client;
  let cached = columnCache.get(key);
  if (!cached) {
    cached = query<{ t: string; c: string; type: string }>(
      db,
      sql`SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
    ).then((rows) => {
      const tables = new Map<string, TableInfo>();
      for (const { t, c, type } of rows) {
        const info = tables.get(t) ?? { columns: new Set<string>(), blobs: new Set<string>() };
        info.columns.add(c);
        if (/blob|binary/i.test(type)) info.blobs.add(c);
        tables.set(t, info);
      }
      return tables;
    });
    columnCache.set(key, cached);
  }
  return cached;
}

/** A stored row as JSON can carry it (blobs as hex, like the triggers write them). */
function encodeRow(row: RowData, blobs: Set<string>): RowData {
  const out: RowData = {};
  for (const [c, v] of Object.entries(row)) out[c] = blobs.has(c) && Buffer.isBuffer(v) ? v.toString("hex").toUpperCase() : v;
  return out;
}

function decode(value: unknown, blob: boolean): unknown {
  if (value == null) return null;
  if (blob && typeof value === "string") return Buffer.from(value, "hex");
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

const id = (name: string) => sql.identifier(name);

async function readRow(db: MysqlDbClient, table: string, rowId: string): Promise<RowData | undefined> {
  return (await query<RowData>(db, sql`SELECT * FROM ${id(table)} WHERE id = ${rowId} LIMIT 1`))[0];
}

/** The business a row belongs to: its own column, or its parent document's. */
async function businessOf(db: MysqlDbClient, table: string, row: RowData): Promise<string | null> {
  if (table === "businesses") return String(row.id);
  const owner = ownerOf(table);
  if (!owner) return (row.business_id as string | null) ?? null;
  const parent = (
    await query<{ b: string }>(db, sql`SELECT business_id AS b FROM ${id(owner.table)} WHERE id = ${row[owner.column] as string}`)
  )[0];
  return parent?.b ?? null;
}

interface Batch {
  device: SyncDevice;
  /** The business's change number when this batch took the lock: later changes are this batch's own. */
  start: number;
  now: number;
  /** Till clock → server clock. */
  offset: number;
  tables: Map<string, TableInfo>;
  rejected: Map<string, { table: string; rowId: string; fields: Set<string> }>;
}

/** An edit time on the server's clock: corrected for the till's clock, never in the future. */
const serverTime = (batch: Batch, at: number) => Math.min(at + batch.offset, batch.now);

function reject(batch: Batch, table: string, rowId: string, field: string): void {
  const k = `${table}:${rowId}`;
  const r = batch.rejected.get(k) ?? { table, rowId, fields: new Set<string>() };
  r.fields.add(field);
  batch.rejected.set(k, r);
}

/**
 * A new document whose number is already used by another one: a till or the server was put back
 * from an older backup and counted from there again. Both are kept; the one arriving gets the
 * first free "A-000123-2", and its till takes that number too.
 */
async function giveFreeNumber(tx: MysqlDbClient, batch: Batch, table: string, rowId: string, data: RowData): Promise<void> {
  const numbered = NUMBERED_TABLES[table];
  if (!numbered) return;
  const { column, docType } = numbered;
  const { businessId, deviceCode } = batch.device;
  const wanted = String(data[column]);
  const used = async (number: string) =>
    (await query(tx, sql`SELECT 1 FROM ${id(table)} WHERE business_id = ${businessId} AND ${id(column)} = ${number} LIMIT 1`))
      .length > 0;
  let number = wanted;
  for (let n = 2; await used(number); n++) number = `${wanted}-${n}`;
  if (number !== wanted) {
    data[column] = number;
    reject(batch, table, rowId, column);
  }
  // Another device's document (a till sending the whole shop again): that device's own count here may be behind it.
  const from = parseDocumentNumber(wanted, docType);
  if (from && from.deviceCode !== deviceCode) await skipUsedNumber(tx as unknown as Db, { businessId, docType, ...from });
}

async function applyEntry(tx: MysqlDbClient, batch: Batch, entry: PushEntry): Promise<void> {
  const { table, rowId } = entry;
  const kind = kindOf(table);
  if (!kind || kind === "local") throw new SyncRefusedError(`"${table}" isn't a synced table.`);
  const info = batch.tables.get(table);
  if (!info) throw new SyncRefusedError(`The server has no table "${table}". Update the server first.`);
  const unknown = Object.keys(entry.data).find((c) => !info.columns.has(c));
  if (unknown)
    throw new SyncRefusedError(`This till has a newer version than the server (${table}.${unknown}). Update the server first.`);

  const data: RowData = Object.fromEntries(Object.entries(entry.data).map(([c, v]) => [c, decode(v, info.blobs.has(c))]));
  const businessId = batch.device.businessId;
  // Activity entries written before the shop existed carry no business: they are this till's.
  if (table === "audit_log" && data.business_id == null && entry.op === "insert") data.business_id = businessId;

  const existing = await readRow(tx, table, rowId);
  if (existing && (await businessOf(tx, table, existing)) !== businessId)
    throw new SyncRefusedError(`A ${table} row belongs to another business.`);

  if (!existing) {
    if (entry.op === "update") throw new SyncRefusedError(`The server doesn't have the ${table} row this till changed.`);
    if (data.id !== rowId) throw new SyncRefusedError(`A ${table} row's id doesn't match.`);
    if ((await businessOf(tx, table, data)) !== businessId)
      throw new SyncRefusedError(`A ${table} row belongs to another business.`);
    if (typeof data.updated_at === "number") data.updated_at = serverTime(batch, data.updated_at);
    await giveFreeNumber(tx, batch, table, rowId, data);
    const columns = Object.keys(data);
    await tx.execute(
      sql`INSERT INTO ${id(table)} (${sql.join(columns.map(id), sql`, `)}) VALUES (${sql.join(
        columns.map((c) => sql`${data[c]}`),
        sql`, `,
      )})`,
    );
    if (kind === "append") await noteSameRow(tx, batch.device, entry, data, batch.start, true);
    return;
  }
  if (kind === "append") {
    if (entry.op === "update") throw new SyncRefusedError(`${table} rows can't be changed.`);
    await noteSameRow(tx, batch.device, entry, data, batch.start, false);
    return; // Already here (a retried push).
  }

  // An edit of an existing row: field by field, the later edit wins. A whole row that is already
  // here (the shop sent again) edits only what differs, and only where it is newer than every edit
  // here, the till's own included: it says what the till had, not what was changed just now. One the
  // till never edited (version 1) has nothing newer: say, its record of a delete also made elsewhere.
  const again = entry.op === "insert";
  const neverEdited = again && data.version === 1;
  const fields = (!again && entry.changed ? entry.changed : Object.keys(data)).filter(
    (f) => !STAMPS.has(f) && f in data && !(again && isDeepStrictEqual(existing[f], data[f])),
  );
  if (!fields.length) return;
  if (fields.includes("business_id") && data.business_id !== existing.business_id)
    throw new SyncRefusedError("A row can't move to another business.");
  const at = serverTime(batch, entry.at);
  // Changes this till hadn't seen when it made the edit, made elsewhere (another till, the web).
  const concurrent = await query<{ changed: string | null; at: number; device: string | null }>(
    tx,
    again
      ? sql`SELECT changed, at, device_id AS device FROM sync_changes
            WHERE business_id = ${businessId} AND table_name = ${table} AND row_id = ${rowId} ORDER BY seq`
      : sql`SELECT changed, at, device_id AS device FROM sync_changes
            WHERE business_id = ${businessId} AND table_name = ${table} AND row_id = ${rowId} AND op = 'update'
              AND seq > ${entry.seen} AND seq <= ${batch.start} AND (device_id IS NULL OR device_id <> ${batch.device.deviceId})
            ORDER BY seq`,
  );
  const otherEdit = new Map<string, number>();
  const editors = new Map<string, (string | null)[]>();
  for (const change of concurrent)
    for (const f of change.changed ? (JSON.parse(change.changed) as string[]) : fields) {
      otherEdit.set(f, change.at);
      editors.set(f, [...(editors.get(f) ?? []), change.device]);
    }
  if (!again) await noteSameEdit(tx, batch.device, entry, editors);

  const accepted: string[] = [];
  const conflicts: { field: string; kept: unknown; discarded: unknown; keptFrom: string }[] = [];
  for (const f of fields) {
    const theirs = otherEdit.get(f);
    const mineWins = !neverEdited && (theirs == null || at > theirs);
    if (mineWins) accepted.push(f);
    if (!again && theirs != null && existing[f] !== data[f]) {
      conflicts.push({
        field: f,
        kept: mineWins ? data[f] : existing[f],
        discarded: mineWins ? existing[f] : data[f],
        keptFrom: mineWins ? `till ${batch.device.deviceCode}` : "an edit made elsewhere",
      });
    }
    if (!mineWins) reject(batch, table, rowId, f);
  }
  if (accepted.length) {
    const sets = [
      ...accepted.map((f) => sql`${id(f)} = ${data[f]}`),
      sql`version = version + 1`,
      sql`updated_at = ${at}`,
      ...("updated_by" in data ? [sql`updated_by = ${data.updated_by}`] : []),
    ];
    await tx.execute(sql`UPDATE ${id(table)} SET ${sql.join(sets, sql`, `)} WHERE id = ${rowId}`);
  }
  if (conflicts.length) {
    await recordAudit(tx as unknown as Db, {
      businessId,
      actor: null,
      deviceCode: batch.device.deviceCode,
      action: "sync.conflict",
      entityType: table,
      entityId: rowId,
      summary: `Two edits to the same ${table.replace(/_/g, " ")} record crossed while offline; the later one was kept`,
      details: { fields: conflicts },
    });
  }
}

/**
 * Whether the server was put back from an older backup since a till last pulled: the till has a
 * change this database never sent it, or its last change isn't here any more. The first alone tells
 * even when new changes have taken the lost ones' numbers, but only since `sent_seq` is kept.
 */
async function wasRestored(
  db: MysqlDbClient,
  { businessId, deviceId }: SyncDevice,
  { after, lastRow }: Partial<Cursor>,
): Promise<boolean> {
  if (!after) return false;
  const [till] = await query<{ sent: number | null }>(
    db,
    sql`SELECT sent_seq AS sent FROM sync_devices WHERE device_id = ${deviceId}`,
  );
  if (till?.sent != null && after > till.sent) return true;
  const [change] = await query<{ row_id: string }>(
    db,
    sql`SELECT row_id FROM sync_changes WHERE business_id = ${businessId} AND seq = ${after}`,
  );
  if (change) return lastRow != null && change.row_id !== lastRow;
  return after > (await lastChange(db, businessId)).seq;
}

/** Applies a till's outbox entries in order, in one transaction; entries already applied are skipped. */
export async function applyPush(db: MysqlDbClient, device: SyncDevice, request: PushRequest): Promise<PushResponse> {
  const entries = [...request.entries].sort((a, b) => a.seq - b.seq);
  if (!entries.length) return { acked: 0, rejected: [] };
  if (await wasRestored(db, device, request)) return { acked: 0, rejected: [], restored: true };
  const tables = await tablesOf(db);
  const now = Date.now();
  return withTransaction(db as unknown as Db, async (handle) => {
    const tx = handle as unknown as MysqlDbClient;
    const { businessId, deviceId } = device;
    // The business's counter lock: this push's changes get consecutive numbers, and a second
    // push from the same till waits here, then sees what the first applied. Taken exclusive at
    // once: INSERT IGNORE on an existing row takes a shared lock, and two pushes each holding it
    // while asking for the exclusive one below deadlocked (one failed with a server error).
    await tx.execute(
      sql`INSERT INTO sync_counters (business_id, seq) VALUES (${businessId}, 0) ON DUPLICATE KEY UPDATE seq = seq`,
    );
    const [{ seq: start }] = (await query<{ seq: number }>(
      tx,
      sql`SELECT seq FROM sync_counters WHERE business_id = ${businessId} FOR UPDATE`,
    )) as [{ seq: number }];
    await tx.execute(sql`INSERT IGNORE INTO sync_devices (device_id, business_id) VALUES (${deviceId}, ${businessId})`);
    const [{ last }] = (await query<{ last: number }>(
      tx,
      sql`SELECT last_pushed_seq AS last FROM sync_devices WHERE device_id = ${deviceId}`,
    )) as [{ last: number }];

    const batch: Batch = { device, start, now, offset: now - request.deviceTime, tables, rejected: new Map() };
    for (const entry of entries) if (entry.seq > last) await applyEntry(tx, batch, entry);

    const acked = Math.max(last, entries.at(-1)!.seq);
    await tx.execute(
      sql`UPDATE sync_changes SET device_id = ${deviceId} WHERE business_id = ${businessId} AND seq > ${start} AND device_id IS NULL`,
    );
    await tx.execute(
      sql`UPDATE sync_devices SET last_pushed_seq = ${acked}, last_push_at = ${now}, problem = NULL, problem_at = NULL WHERE device_id = ${deviceId}`,
    );

    const rejected: RejectedFields[] = [];
    for (const { table, rowId, fields } of batch.rejected.values()) {
      const row = encodeRow((await readRow(tx, table, rowId))!, tables.get(table)!.blobs);
      rejected.push({ table, rowId, values: Object.fromEntries([...fields].map((f) => [f, row[f]])) });
    }
    return { acked, rejected };
  });
}

/** Keeps why a till's push failed: it tries the same rows again and again, so its sync stands still until someone looks. */
export async function recordPushProblem(db: MysqlDbClient, device: SyncDevice, problem: string): Promise<void> {
  const text = problem.slice(0, 500);
  await db.execute(
    sql`INSERT INTO sync_devices (device_id, business_id, problem, problem_at)
        VALUES (${device.deviceId}, ${device.businessId}, ${text}, ${Date.now()})
        ON DUPLICATE KEY UPDATE problem = VALUES(problem), problem_at = COALESCE(problem_at, VALUES(problem_at))`,
  );
}

/** The business's changes after the till's cursor, in commit order. */
export async function readChanges(db: MysqlDbClient, device: SyncDevice, cursor: Cursor, limit: number): Promise<PullResponse> {
  if (await wasRestored(db, device, cursor)) return { changes: [], more: false, restored: true };
  const rows = await query<{ seq: number; table_name: string; row_id: string; op: Change["op"]; data: string }>(
    db,
    sql`SELECT seq, table_name, row_id, op, data FROM sync_changes
        WHERE business_id = ${device.businessId} AND seq > ${cursor.after} ORDER BY seq LIMIT ${limit + 1}`,
  );
  const sent = rows.slice(0, limit).at(-1)?.seq ?? cursor.after;
  await db.execute(
    sql`INSERT INTO sync_devices (device_id, business_id, last_pull_at, pulled_seq, sent_seq)
        VALUES (${device.deviceId}, ${device.businessId}, ${Date.now()}, ${cursor.after}, ${sent})
        ON DUPLICATE KEY UPDATE last_pull_at = VALUES(last_pull_at), pulled_seq = VALUES(pulled_seq),
          sent_seq = GREATEST(COALESCE(sent_seq, 0), VALUES(sent_seq))`,
  );
  return {
    changes: rows
      .slice(0, limit)
      .map((r) => ({ seq: r.seq, table: r.table_name, rowId: r.row_id, op: r.op, data: JSON.parse(r.data) as RowData })),
    more: rows.length > limit,
  };
}

/** Where a till that downloads every table now goes on pulling from: the business's latest change. */
export async function currentStatus(db: MysqlDbClient, { businessId, deviceId }: SyncDevice): Promise<StatusResponse> {
  const status = await lastChange(db, businessId);
  await db.execute(
    sql`UPDATE sync_devices SET sent_seq = ${status.seq} WHERE device_id = ${deviceId} AND sent_seq < ${status.seq}`,
  );
  return status;
}

async function lastChange(db: MysqlDbClient, businessId: string): Promise<StatusResponse> {
  const [last] = await query<{ seq: number; lastRow: string }>(
    db,
    sql`SELECT seq, row_id AS lastRow FROM sync_changes WHERE business_id = ${businessId} ORDER BY seq DESC LIMIT 1`,
  );
  return last ?? { seq: 0, lastRow: null };
}

/** A table's rows of one business (`t`), through the parent document for line tables. */
function scopeOf(table: string, businessId: string): { join: SQL; where: SQL } {
  const owner = ownerOf(table);
  return {
    join: owner ? sql`JOIN ${id(owner.table)} p ON p.id = t.${id(owner.column)}` : sql``,
    where:
      table === "businesses"
        ? sql`t.id = ${businessId}`
        : owner
          ? sql`p.business_id = ${businessId}`
          : sql`t.business_id = ${businessId}`,
  };
}

/** One page of a table's current rows for the business, by id. */
export async function readSnapshot(
  db: MysqlDbClient,
  businessId: string,
  table: string,
  afterId: string | undefined,
  limit: number,
): Promise<SnapshotResponse> {
  const kind = kindOf(table);
  if (!kind || kind === "local") throw new SyncRefusedError(`"${table}" isn't a synced table.`);
  const after = afterId ? sql`AND t.id > ${afterId}` : sql``;
  const { join, where } = scopeOf(table, businessId);
  const rows = await query<RowData>(
    db,
    sql`SELECT t.* FROM ${id(table)} t ${join} WHERE ${where} ${after} ORDER BY t.id LIMIT ${limit + 1}`,
  );
  const { blobs } = (await tablesOf(db)).get(table)!;
  return { rows: rows.slice(0, limit).map((r) => encodeRow(r, blobs)), more: rows.length > limit };
}

/** The business's row counts and ledger totals (protocol CHECKED_TOTALS), to compare with a till's. */
export async function fingerprintOf(db: MysqlDbClient, businessId: string): Promise<Fingerprint> {
  const out: Fingerprint = {};
  for (const [table, kind] of Object.entries(SYNC_TABLES)) {
    if (kind === "local" || UNCHECKED_TABLES.has(table)) continue;
    const { join, where } = scopeOf(table, businessId);
    const total = CHECKED_TOTALS[table];
    const [row] = await query<{ n: unknown; total: unknown }>(
      db,
      sql`SELECT COUNT(*) AS n, ${total ? sql.raw(`COALESCE(${total}, 0)`) : sql`0`} AS total FROM ${id(table)} t ${join} WHERE ${where}`,
    );
    out[table] = Number(row!.n);
    if (total) out[`${table} total`] = Number(row!.total);
  }
  return out;
}

/**
 * A shop that worked offline goes online (B5): its first rows (the business, its branches, the
 * till and the owner) are written as that till's, keeping their ids, and `then` runs in the same
 * transaction (the owner's login and the till's token). Everything else arrives by the till's
 * normal push. Refused when the shop is already on the server.
 */
export async function seedBusiness<T>(
  db: MysqlDbClient,
  device: SyncDevice,
  rows: { table: string; data: RowData }[],
  then: (tx: MysqlDbClient) => Promise<T>,
): Promise<T> {
  const tables = await tablesOf(db);
  const now = Date.now();
  return withTransaction(db as unknown as Db, async (handle) => {
    const tx = handle as unknown as MysqlDbClient;
    if ((await query(tx, sql`SELECT 1 FROM businesses WHERE id = ${device.businessId}`)).length)
      throw new SyncRefusedError("This shop is already online. Sign in to it instead.");
    await tx.execute(sql`INSERT IGNORE INTO sync_counters (business_id, seq) VALUES (${device.businessId}, 0)`);
    await query(tx, sql`SELECT seq FROM sync_counters WHERE business_id = ${device.businessId} FOR UPDATE`);
    const batch: Batch = { device, start: 0, now, offset: 0, tables, rejected: new Map() };
    for (const { table, data } of rows) {
      await applyEntry(tx, batch, { seq: 0, table, rowId: String(data.id), op: "insert", changed: null, data, at: now, seen: 0 });
    }
    await tx.execute(
      sql`UPDATE sync_changes SET device_id = ${device.deviceId} WHERE business_id = ${device.businessId} AND device_id IS NULL`,
    );
    return then(tx);
  });
}
