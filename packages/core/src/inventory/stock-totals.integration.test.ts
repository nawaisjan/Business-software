import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { branches, businesses, items, stockLedger, stockTotals, syncQueue, warehouses } from "@business-suite/db/schema";
import { createTestDb, TEST_DB, wrongStockTotals } from "../test-utils/create-test-db";
import { branchStockValue, getCostPosition } from "../costing/stock-cost";
import { insertRow, withTransaction, type Db } from "../lib/db";
import { getItemStockByWarehouse } from "./get-item-stock-by-warehouse";
import { getStockLevel } from "./get-stock-level";
import { deleteItems } from "./item-bulk-actions";
import { listItemsWithStock } from "./list-items-with-stock";
import { stockAt } from "./service-items";

/** Ready stock totals (plans/research/data-growth.md, C). Every other test checks them too: test-utils/check-stock-totals.ts. */
describe("stock totals (integration)", () => {
  let db: Db;
  let businessId: string;
  let branchId: string;
  let shop: string;
  let godown: string;
  let itemId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" })).id;
    branchId = (await insertRow(db, branches, { businessId, name: "Main branch" })).id;
    shop = (await insertRow(db, warehouses, { businessId, name: "Main", branchId })).id;
    godown = (await insertRow(db, warehouses, { businessId, name: "Godown" })).id;
    itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 500 })).id;
  });

  const move = (warehouseId: string, changeQty: number, valueDelta: number, tx = db) =>
    insertRow(tx, stockLedger, { businessId, warehouseId, itemId, changeQty, valueDelta, reason: "manual_adjustment" });
  const totals = async () =>
    (await db.select().from(stockTotals)).map((t) => [t.warehouseId === shop ? "shop" : "godown", t.qty, t.value]).sort();
  const run = (statement: string) =>
    TEST_DB === "sqlite"
      ? db.run(sql.raw(statement))
      : (db as unknown as { execute(q: unknown): unknown }).execute(sql.raw(statement));

  /** What the app does at every start. */
  async function startAgain() {
    if (TEST_DB === "mariadb") {
      const { installMysqlSyncTriggers } = await import("@business-suite/db/mysql");
      await installMysqlSyncTriggers(db as unknown as Parameters<typeof installMysqlSyncTriggers>[0]);
    } else {
      const { installSyncTriggers } = await import("@business-suite/db");
      installSyncTriggers(db.$client);
    }
  }

  it("adds every movement to its item and place, below zero too", async () => {
    await move(shop, 10, 1000);
    await move(shop, -12, -1200);
    await move(godown, 5, 0);
    expect(await totals()).toEqual([
      ["godown", 5, 0],
      ["shop", -2, -200],
    ]);
  });

  it("changes nothing when the movement is rolled back, or is already there", async () => {
    const entry = await move(shop, 10, 1000);
    await expect(
      withTransaction(db, async (tx) => {
        await move(shop, 5, 500, tx);
        throw new Error("cancelled");
      }),
    ).rejects.toThrow("cancelled");
    const ignore = TEST_DB === "sqlite" ? "INSERT OR IGNORE" : "INSERT IGNORE";
    await run(`${ignore} INTO stock_ledger SELECT * FROM stock_ledger WHERE id = '${entry.id}'`);
    expect(await totals()).toEqual([["shop", 10, 1000]]);
  });

  it("is what every screen and sale reads", async () => {
    await move(shop, 10, 1000);
    // A wrong total shows up everywhere: nobody is adding up the ledger any more.
    await db.update(stockTotals).set({ qty: 7, value: 1400 });
    expect(await getCostPosition(db, businessId, itemId)).toEqual({ qty: 7, value: 1400 });
    expect(await getStockLevel(db, { businessId, itemId })).toBe(7);
    expect(await getStockLevel(db, { businessId, itemId, warehouseId: shop })).toBe(7);
    expect(await stockAt(db, businessId, shop, [itemId])).toEqual(new Map([[itemId, 7]]));
    expect((await getItemStockByWarehouse(db, { businessId, itemId })).map((w) => [w.warehouseName, w.stock])).toEqual(
      expect.arrayContaining([
        ["Main", 7],
        ["Godown", 0],
      ]),
    );
    expect((await listItemsWithStock(db, { businessId }))[0]).toMatchObject({
      currentStock: 7,
      stockValue: 1400,
      averageCost: 200,
    });
    expect((await deleteItems(db, { businessId }, [itemId])).withStock).toEqual([{ id: itemId, name: "Cup", qty: 7 }]);
    expect(await branchStockValue(db, businessId, branchId)).toBe(1400);
    await startAgain();
  });

  it("is put right from the ledger at the next start: wrong, missing and extra totals", async () => {
    await move(shop, 10, 1000);
    await move(godown, 5, 500);
    await db.update(stockTotals).set({ qty: 99 }).where(eq(stockTotals.warehouseId, shop));
    await db.delete(stockTotals).where(eq(stockTotals.warehouseId, godown));
    await db.insert(stockTotals).values({ businessId, warehouseId: shop, itemId: crypto.randomUUID(), qty: 1, value: 1 });
    expect(await wrongStockTotals(db)).toHaveLength(1);
    await startAgain();
    expect(await wrongStockTotals(db)).toEqual([]);
    expect(await totals()).toEqual([
      ["godown", 5, 500],
      ["shop", 10, 1000],
    ]);
  });

  it.skipIf(TEST_DB === "mariadb")("stays on this device: only the movement is sent", async () => {
    const { queueWholeShop } = await import("@business-suite/db");
    queueWholeShop(db.$client); // the shop went online
    const entry = await move(shop, 10, 1000);
    const sent = await db.select().from(syncQueue).where(eq(syncQueue.rowId, entry.id));
    expect(sent).toHaveLength(1);
    expect((await db.select().from(syncQueue)).map((q) => q.tableName)).not.toContain("stock_totals");
  });
});
