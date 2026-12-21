import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq, getTableColumns, getTableName, is, Table } from "drizzle-orm";
import * as schema from "@business-suite/db/schema";
import { SYNC_OWNERS, SYNC_TABLES, runAsWriter, installSyncTriggers, migrateSqlite, queueWholeShop } from "@business-suite/db";
import { businesses, warehouses, accounts, items, parties, stockLedger, syncQueue } from "@business-suite/db/schema";
import { createTestDb, TEST_DB } from "../test-utils/create-test-db";
import { insertRow, withTransaction, type Db } from "./db";
import { createParty } from "../ledger/create-party";
import { updateParty } from "../ledger/update-party";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { createSale } from "../invoice/create-sale";
import { holdBill, discardHeldBill } from "../held/held-bills";

const require = createRequire(import.meta.url);
const STAMPS = ["version", "updatedAt", "updatedBy"];
const OWNER = "11111111-1111-4111-8111-111111111111";
const CASHIER = "22222222-2222-4222-8222-222222222222";

describe("sync-ready data: every table classified", () => {
  const tables = Object.values(schema).filter((t) => is(t, Table)) as unknown as Table[];

  it("lists every table, and only real tables", () => {
    const names = tables.map((t) => getTableName(t)).sort();
    // The MariaDB schema has no desktop-only tables (the outbox, the pull cursor, this_device).
    const expected = Object.keys(SYNC_TABLES).filter((n) => TEST_DB === "sqlite" || !["sync_queue", "sync_state", "this_device"].includes(n));
    expect(names).toEqual(expected.sort());
  });

  it("gives edit stamps to editable tables, and none to append-only ones", () => {
    for (const table of tables) {
      const kind = SYNC_TABLES[getTableName(table) as keyof typeof SYNC_TABLES];
      if (kind === "local") continue;
      const stamps = STAMPS.filter((stamp) => stamp in getTableColumns(table));
      expect([getTableName(table), stamps]).toEqual([getTableName(table), kind === "editable" ? STAMPS : []]);
    }
  });
});

describe("sync-ready data: what sync relies on", () => {
  const synced = Object.entries(SYNC_TABLES).filter(([, kind]) => kind !== "local").map(([name]) => name);
  const columnsOf = (name: string) => {
    const table = (Object.values(schema) as unknown[]).find((t) => is(t, Table) && getTableName(t as Table) === name) as Table;
    return Object.values(getTableColumns(table)).map((c) => c.name);
  };

  it("lists synced tables parents first (a new till downloads them in this order)", async () => {
    if (TEST_DB !== "sqlite") return;
    const db = await createTestDb();
    for (const [i, table] of synced.entries()) {
      const parents = (db.$client as Database.Database).pragma(`foreign_key_list("${table}")`) as { table: string }[];
      for (const { table: parent } of parents) {
        if (parent !== table && synced.includes(parent)) expect([table, parent, synced.indexOf(parent) < i]).toEqual([table, parent, true]);
      }
    }
  });

  it("knows the business of every synced row: its own column, or its parent document's", () => {
    for (const table of synced) {
      if (table === "businesses") continue;
      const owner = SYNC_OWNERS[table as keyof typeof SYNC_OWNERS];
      expect([table, columnsOf(table).includes("business_id") || (!!owner && columnsOf(table).includes(owner.column))]).toEqual([table, true]);
    }
  });
});

describe("sync-ready data: edit stamps", () => {
  let db: Db;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
  });

  const asUser = <T>(userId: string | null, fn: () => Promise<T>) => runAsWriter({ userId, deviceCode: "A" }, fn);

  it("stamps a new row with version 1, the time and the writer", async () => {
    const before = Date.now();
    const party = await asUser(OWNER, () => createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 }));
    expect(party).toMatchObject({ version: 1, updatedBy: OWNER });
    expect(party.updatedAt).toBeGreaterThanOrEqual(before);
  });

  it("counts every edit and records who made it", async () => {
    const party = await asUser(OWNER, () => createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 }));
    const { after } = await asUser(CASHIER, () => updateParty(db, businessId, { partyId: party.id, name: "Ali Raza" }));
    expect(after).toMatchObject({ version: 2, updatedBy: CASHIER });
    expect(after.updatedAt).toBeGreaterThanOrEqual(party.updatedAt);
    // Without a writer (a system write) the editor is unknown, not the previous one.
    const [again] = await (async () => {
      await db.update(parties).set({ address: "Anarkali" }).where(eq(parties.id, party.id));
      return db.select().from(parties).where(eq(parties.id, party.id));
    })();
    expect(again).toMatchObject({ version: 3, updatedBy: null });
  });

  it("stamps every row of a bulk update", async () => {
    const a = await insertRow(db, items, { businessId, name: "Cup", salePrice: 100 });
    const b = await insertRow(db, items, { businessId, name: "Mug", salePrice: 100 });
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    await asUser(OWNER, () => bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: a.id, salePrice: 2 }, { itemId: b.id, salePrice: 3 }]));
    const rows = await db.select({ version: items.version, updatedBy: items.updatedBy }).from(items);
    expect(rows).toEqual([{ version: 2, updatedBy: OWNER }, { version: 2, updatedBy: OWNER }]);
  });

  it("keeps stamps given explicitly (a row pulled from the server)", async () => {
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    await db.update(parties).set({ name: "Ali K", version: 7, updatedAt: 123, updatedBy: CASHIER }).where(eq(parties.id, party.id));
    const [row] = await db.select().from(parties).where(eq(parties.id, party.id));
    expect(row).toMatchObject({ version: 7, updatedAt: 123, updatedBy: CASHIER });
  });
});

// The outbox and the integrity triggers are the desktop's (SQLite); the server keeps its own change feed.
describe.skipIf(TEST_DB === "mariadb")("sync-ready data: outbox and integrity (SQLite)", () => {
  let db: Db;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashAccountId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    queueWholeShop(sqlite()); // the shop went online
  });

  it("queues nothing in a shop that never went online; going online queues every row once, and writes from then on", async () => {
    const own = (await createTestDb()).$client as Database.Database;
    const waiting = () => own.prepare("SELECT table_name AS t, op FROM sync_queue ORDER BY seq").all();
    own.exec("INSERT INTO businesses (id, name, business_type, created_at, updated_at) VALUES ('b1', 'Shop', 'retail', 1, 1)");
    own.exec("UPDATE businesses SET name = 'New name', updated_at = 2");
    expect(waiting()).toEqual([]);
    expect(queueWholeShop(own)).toBe(1);
    own.exec("UPDATE businesses SET name = 'Newer name', updated_at = 3");
    expect(waiting()).toEqual([
      { t: "businesses", op: "insert" },
      { t: "businesses", op: "update" },
    ]);
  });

  const outbox = async () =>
    (await db.select().from(syncQueue).orderBy(syncQueue.seq)).map((r) => ({ table: r.tableName, row: r.rowId, op: r.op, changed: r.changed && JSON.parse(r.changed) }));
  const sqlite = () => db.$client as Database.Database;

  it("queues every write of a synced table in write order: a bill before its lines", async () => {
    const itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 500 })).id;
    db.delete(syncQueue).run();
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 5, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 5 }], channel: "invoice" },
    );
    const queued = await outbox();
    const tables = queued.map((q) => q.table);
    expect(queued[0]).toMatchObject({ table: "sales", row: sale.id, op: "insert" });
    expect(tables).toEqual(expect.arrayContaining(["sale_items", "stock_ledger", "account_ledger"]));
    expect(tables.indexOf("sale_items")).toBeGreaterThan(tables.indexOf("sales"));
  });

  it("records which columns an update changed, and nothing for an update that changes nothing", async () => {
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    await db.update(parties).set({ name: "Ali Raza", phone: null }).where(eq(parties.id, party.id));
    await db.update(parties).set({ name: "Ali Raza" }).where(eq(parties.id, party.id));
    expect((await outbox()).slice(-2)).toEqual([
      { table: "parties", row: party.id, op: "insert", changed: null },
      { table: "parties", row: party.id, op: "update", changed: ["name"] },
    ]);
  });

  it("carries the data each write produced: the whole row on insert, the changes and stamps on update", async () => {
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer", phone: "0300" });
    await runAsWriter({ userId: OWNER, deviceCode: "A" }, async () => { await db.update(parties).set({ name: "Ali Raza" }).where(eq(parties.id, party.id)); });
    const [insert, update] = (await db.select().from(syncQueue).where(eq(syncQueue.rowId, party.id)).orderBy(syncQueue.seq)).map((r) => JSON.parse(r.data));
    expect(insert).toMatchObject({ id: party.id, business_id: businessId, name: "Ali", phone: "0300", version: 1 });
    expect(update).toEqual({ name: "Ali Raza", version: 2, updated_at: expect.any(Number), updated_by: OWNER });
  });

  it("sends blobs as hex, and an image only when it changed", async () => {
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 500, image: Buffer.from([0xca, 0xfe]) });
    await db.update(items).set({ salePrice: 600 }).where(eq(items.id, item.id));
    const [insert, update] = (await db.select().from(syncQueue).where(eq(syncQueue.rowId, item.id)).orderBy(syncQueue.seq)).map((r) => JSON.parse(r.data));
    expect(insert.image).toBe("CAFE");
    expect(update).not.toHaveProperty("image");
    expect(update.sale_price).toBe(600);
  });

  it("stamps each write with how far this device had pulled", async () => {
    sqlite().prepare("UPDATE sync_state SET pulled_seq = 42 WHERE id = 1").run();
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    const [row] = await db.select().from(syncQueue).where(eq(syncQueue.rowId, party.id));
    expect(row!.seenSeq).toBe(42);
  });

  it("queues nothing for a write that rolls back", async () => {
    const before = (await outbox()).length;
    await expect(
      withTransaction(db, async (tx) => {
        await insertRow(tx, parties, { businessId, name: "Ghost", type: "customer" });
        throw new Error("cancelled");
      }),
    ).rejects.toThrow("cancelled");
    expect(await outbox()).toHaveLength(before);
  });

  it("never queues device-local tables", async () => {
    const held = await holdBill(db, { businessId }, { screen: "pos", itemCount: 1, total: 100, data: {} });
    await discardHeldBill(db, businessId, held.id);
    expect((await outbox()).map((q) => q.table)).not.toContain("held_bills");
  });

  it("refuses to change or delete append-only rows, and to delete synced rows", async () => {
    const itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 500 })).id;
    const entry = await insertRow(db, stockLedger, { businessId, warehouseId, itemId, changeQty: 5, reason: "manual_adjustment" });
    await expect(db.update(stockLedger).set({ changeQty: 50 }).where(eq(stockLedger.id, entry.id))).rejects.toThrow(/append-only/);
    await expect(db.delete(stockLedger).where(eq(stockLedger.id, entry.id))).rejects.toThrow(/never deleted/);
    await expect(db.delete(items).where(eq(items.id, itemId))).rejects.toThrow(/never deleted/);
  });

  it("tracks a column added later once the triggers are reinstalled (every startup)", async () => {
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    sqlite().exec("ALTER TABLE parties ADD COLUMN nickname text");
    installSyncTriggers(sqlite());
    sqlite().prepare("UPDATE parties SET nickname = 'AK' WHERE id = ?").run(party.id);
    expect((await outbox()).at(-1)).toMatchObject({ op: "update", changed: ["nickname"] });
  });
});

const migrationsFolder = path.join(path.dirname(require.resolve("@business-suite/db/package.json")), "migrations");

/** A copy of the migrations folder that stops before `tag` (a shop on an earlier version). */
function migrationsBefore(tag: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bs-migrations-"));
  fs.cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.slice(0, journal.entries.findIndex((e: { tag: string }) => e.tag === tag));
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe.skipIf(TEST_DB === "mariadb")("sync-ready migration (existing shop upgrading)", () => {
  it("makes the install till A, moves PIN lockouts off users, stamps rows, and queues nothing", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    const oldFolder = migrationsBefore("0021_sync_ready");
    migrate(drizzle(sqlite), { migrationsFolder: oldFolder });
    fs.rmSync(oldFolder, { recursive: true, force: true });
    sqlite.exec(`
      INSERT INTO businesses (id, name, business_type, created_at) VALUES ('b1', 'Shop', 'retail', 1000);
      INSERT INTO users (id, business_id, name, role, pin_hash, failed_pin_attempts, pin_locked_until, created_at) VALUES
        ('u1', 'b1', 'Ali', 'cashier', 'x', 6, 99999, 2000),
        ('u2', 'b1', 'Sara', 'owner', 'x', 0, NULL, 3000);
    `);

    migrateSqlite(sqlite, migrationsFolder);

    const devices = sqlite.prepare("SELECT id, business_id, code, name, version FROM devices").all() as { id: string }[];
    expect(devices).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/), business_id: "b1", code: "A", name: "Till A", version: 1 }]);
    expect(sqlite.prepare("SELECT device_id FROM this_device").all()).toEqual([{ device_id: devices[0]!.id }]);
    expect(sqlite.prepare("SELECT * FROM pin_lockouts").all()).toEqual([{ user_id: "u1", failed_attempts: 6, locked_until: 99999 }]);
    expect(sqlite.prepare("SELECT id, version, updated_at FROM users ORDER BY id").all()).toEqual([
      { id: "u1", version: 1, updated_at: 2000 },
      { id: "u2", version: 1, updated_at: 3000 },
    ]);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM sync_queue").get()).toEqual({ n: 0 });
    // …and nothing is until it goes online.
    sqlite.exec("INSERT INTO parties (id, business_id, name, type, created_at, updated_at) VALUES ('p1', 'b1', 'Ali', 'customer', 1, 1)");
    expect(sqlite.prepare("SELECT table_name, row_id FROM sync_queue").all()).toEqual([]);
  });
});

describe.skipIf(TEST_DB === "mariadb")("outbox migration (existing shop upgrading)", () => {
  /** A shop on the version before, with two changes in its outbox, having pulled up to `pulledSeq`. */
  function upgraded(pulledSeq: number) {
    const sqlite = new Database(":memory:");
    const oldFolder = migrationsBefore("0071_opposite_cloak");
    migrate(drizzle(sqlite), { migrationsFolder: oldFolder });
    fs.rmSync(oldFolder, { recursive: true, force: true });
    sqlite.exec(`
      INSERT INTO businesses (id, name, business_type, created_at, updated_at) VALUES ('b1', 'Shop', 'retail', 1, 1);
      INSERT INTO sync_queue (table_name, row_id, op, data, seen_seq, created_at) VALUES
        ('businesses', 'b1', 'insert', '{}', 0, 1), ('businesses', 'b1', 'update', '{}', 0, 2);
      UPDATE sync_state SET pulled_seq = ${pulledSeq};
    `);
    migrateSqlite(sqlite, migrationsFolder);
    const waiting = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM sync_queue").get() as { n: number }).n;
    return { sqlite, waiting };
  }

  it("empties the outbox of a shop that was never online, and stops filling it", () => {
    const { sqlite, waiting } = upgraded(0);
    expect(waiting()).toBe(0);
    sqlite.exec("UPDATE businesses SET name = 'Later', updated_at = 3");
    expect(waiting()).toBe(0);
  });

  it("keeps what an online till still has to send, and goes on queueing", () => {
    const { sqlite, waiting } = upgraded(9);
    expect(waiting()).toBe(2);
    sqlite.exec("UPDATE businesses SET name = 'Later', updated_at = 3");
    expect(waiting()).toBe(3);
  });
});
