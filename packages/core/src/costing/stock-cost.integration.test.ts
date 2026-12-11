import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, saleItems, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { createItem } from "../inventory/create-item";
import { updateItem } from "../inventory/update-item";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { createTransfer } from "../inventory/stock-transfers";
import { importItems } from "../import/import-items";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { getStockSummary } from "../reports/get-stock-summary";
import { getItemProfitSummary } from "../reports/get-item-profit-summary";
import { getItemLedger } from "../reports/get-item-ledger";
import { withoutCosts } from "../users/permissions";
import { getCostPosition, currentUnitCost } from "./stock-cost";
import { insertRow } from "../lib/db";

describe("weighted average cost on sale lines (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let itemId: string;
  let customerId: string;
  let supplierId: string;

  const now = () => Date.now();
  const buy = (qty: number, unitCost: number, id = itemId) =>
    createPurchase(db, { businessId, warehouseId }, { partyId: supplierId, date: now(), items: [{ itemId: id, qty, unitCost }] });
  const sell = (lines: { qty: number; unitPrice?: number; itemId?: string }[]) =>
    createSale(
      db,
      { businessId, warehouseId },
      {
        partyId: customerId,
        date: now(),
        channel: "invoice",
        items: lines.map((l) => ({ itemId: l.itemId ?? itemId, qty: l.qty, unitPrice: l.unitPrice ?? 200 })),
      },
    );
  const linesOf = async (saleId: string) =>
    await db.select().from(saleItems).where(eq(saleItems.saleId, saleId)).orderBy(saleItems.position);
  const position = (id = itemId) => getCostPosition(db, businessId, id);
  const profit = (id = itemId) => getItemProfitSummary(db, { businessId, itemId: id, dateStart: 0, dateEnd: now() + 1000 });

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const other = await insertRow(db, warehouses, { businessId, name: "Godown" });
    otherWarehouseId = other!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 });
    itemId = item!.id;
    const customer = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    customerId = customer!.id;
    const supplier = await insertRow(db, parties, { businessId, name: "Supplier Co", type: "supplier" });
    supplierId = supplier!.id;
  });

  it("stamps the weighted average of all purchases on the sale line", async () => {
    await buy(10, 100);
    await buy(10, 130);
    const sale = await sell([{ qty: 4 }]);

    const [line] = await linesOf(sale.id);
    expect(line!.unitCost).toBe(11500);
    expect(line!.costTotal).toBe(46000);
    expect(await position()).toEqual({ qty: 16, value: 184000 });
  });

  it("keeps past profit when the purchase price changes later (the bug this fixes)", async () => {
    await buy(10, 100);
    await sell([{ qty: 2, unitPrice: 150 }]);
    expect((await profit()).totalCost).toBe(20000);

    await updateItem(db, { businessId }, itemId, { name: "Cup", salePrice: 200, purchasePrice: 180 });
    await buy(10, 180);

    const summary = await profit();
    expect(summary.totalCost).toBe(20000);
    expect(summary.profit).toBe(30000 - 20000);
    expect(summary.unitsWithEstimatedCost).toBe(0);
  });

  it("averages fractional paisa without drift: selling everything takes exactly the stock value", async () => {
    await buy(1, 10);
    await buy(2, 10.01); // value 1000 + 2002 = 3002 paisa for 3 units → 1000.67 each
    const a = await sell([{ qty: 1 }]);
    const b = await sell([{ qty: 1 }]);
    const c = await sell([{ qty: 1 }]);
    const costs = await Promise.all([a, b, c].map(async (s) => (await linesOf(s.id))[0]!.costTotal!));
    expect(costs.reduce((x, y) => x + y, 0)).toBe(3002);
    expect(await position()).toEqual({ qty: 0, value: 0 });
  });

  it("costs several lines of the same item in one sale one after another", async () => {
    await buy(2, 100);
    await buy(2, 200);
    const sale = await sell([{ qty: 1 }, { qty: 3 }]);
    const lines = await linesOf(sale.id);
    expect(lines.map((l) => l.costTotal)).toEqual([15000, 45000]);
    expect(await position()).toEqual({ qty: 0, value: 0 });
  });

  it("selling with no stock uses the purchase price; the next purchase restarts the average", async () => {
    await db.update(items).set({ purchasePrice: 10000 }).where(eq(items.id, itemId));
    const sale = await sell([{ qty: 5 }]);
    expect((await linesOf(sale.id))[0]).toMatchObject({ unitCost: 10000, costTotal: 50000 });
    expect(await position()).toEqual({ qty: -5, value: -50000 });

    await buy(10, 120);
    expect(await position()).toEqual({ qty: 5, value: 60000 });
    expect(await currentUnitCost(db, businessId, itemId)).toBe(12000);
  });

  it("records cost as unknown (not zero) when the item has no cost at all, and reports it as estimated", async () => {
    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", reason: "count", qty: 5, date: now() });
    const sale = await sell([{ qty: 2 }]);
    expect((await linesOf(sale.id))[0]).toMatchObject({ unitCost: null, costTotal: null });

    const summary = await profit();
    expect(summary.unitsWithEstimatedCost).toBe(2);
    expect(summary.totalCost).toBe(0);
  });

  it("estimates lines without a stamped cost (old sales) at today's purchase price", async () => {
    const sale = await sell([{ qty: 3 }]);
    expect((await linesOf(sale.id))[0]!.costTotal).toBeNull();
    await db.update(items).set({ purchasePrice: 5000 }).where(eq(items.id, itemId));

    const summary = await profit();
    expect(summary.totalCost).toBe(15000);
    expect(summary.unitsWithEstimatedCost).toBe(3);
  });

  it("values opening stock at the purchase price entered, or leaves it unvalued without one", async () => {
    const priced = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Plate", salePrice: 300, purchasePrice: 250, openingStock: 4 },
    );
    expect(await position(priced.id)).toEqual({ qty: 4, value: 100000 });

    const unpriced = await createItem(db, { businessId, warehouseId }, { name: "Bowl", salePrice: 300, openingStock: 4 });
    expect(await position(unpriced.id)).toEqual({ qty: 4, value: 0 });
    expect(await currentUnitCost(db, businessId, unpriced.id)).toBeNull();
  });

  it("values bulk-imported opening stock and bulk-edit adjustments", async () => {
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [{ name: "Spoon", salePrice: 50, purchasePrice: 30, openingStock: 10 }],
      "skip",
    );
    expect(result.created).toBe(1);
    const spoon = (await db.select().from(items).where(eq(items.name, "Spoon")))[0]!;
    expect(await position(spoon.id)).toEqual({ qty: 10, value: 30000 });

    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: spoon.id, stockAdjustment: -4 }]);
    expect(await position(spoon.id)).toEqual({ qty: 6, value: 18000 });
  });

  it("void gives the exact value back, and a replaced sale is costed after the void", async () => {
    await buy(10, 100);
    await buy(10, 130);
    const sale = await sell([{ qty: 4 }]);
    await voidSale(db, { businessId }, sale.id);
    expect(await position()).toEqual({ qty: 20, value: 230000 });

    const again = await sell([{ qty: 4 }]);
    const replaced = await replaceSale(db, { businessId, warehouseId }, again.id, {
      partyId: customerId,
      date: now(),
      channel: "invoice",
      items: [{ itemId, qty: 2, unitPrice: 200 }],
    });
    expect((await linesOf(replaced.id))[0]).toMatchObject({ unitCost: 11500, costTotal: 23000 });
    expect(await position()).toEqual({ qty: 18, value: 207000 });
  });

  it("manual stock in/out moves stock at the average without changing it", async () => {
    await buy(10, 100);
    await buy(10, 130);
    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", reason: "count", qty: 4, date: now() });
    expect(await position()).toEqual({ qty: 24, value: 276000 });
    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "out", reason: "count", qty: 8, date: now() });
    expect(await position()).toEqual({ qty: 16, value: 184000 });
  });

  it("a transfer between warehouses doesn't change the item's average", async () => {
    await buy(10, 100);
    await createTransfer(
      db,
      { businessId },
      { fromWarehouseId: warehouseId, toWarehouseId: otherWarehouseId, date: now(), lines: [{ itemId, qty: 4 }] },
    );
    expect(await position()).toEqual({ qty: 10, value: 100000 });
  });

  it("a purchase updates the item's purchase price, except for free lines", async () => {
    await buy(5, 120);
    expect((await db.select().from(items).where(eq(items.id, itemId)))[0]!.purchasePrice).toBe(12000);
    await buy(1, 0);
    expect((await db.select().from(items).where(eq(items.id, itemId)))[0]!.purchasePrice).toBe(12000);
  });

  it("only counts the business's own stock rows", async () => {
    const otherBusiness = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    await buy(10, 100);
    expect(await getCostPosition(db, otherBusiness!.id, itemId)).toEqual({ qty: 0, value: 0 });
    expect(await currentUnitCost(db, otherBusiness!.id, itemId)).toBeNull();
  });

  it("lists average cost and stock value, and strips them for users without cost access", async () => {
    await buy(10, 100);
    await buy(10, 130);
    const [row] = await listItemsWithStock(db, { businessId });
    expect(row).toMatchObject({ currentStock: 20, averageCost: 11500, stockValue: 230000 });

    const summary = await getStockSummary(db, businessId);
    expect(summary.totalStockValue).toBe(230000);

    expect(withoutCosts(row!)).toMatchObject({ purchasePrice: null, averageCost: null, stockValue: 0 });
  });

  it("falls back to qty × purchase price for stock value when stock was never valued, and 0 below zero stock", async () => {
    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", reason: "count", qty: 5, date: now() });
    await db.update(items).set({ purchasePrice: 4000 }).where(eq(items.id, itemId));
    let [row] = await listItemsWithStock(db, { businessId });
    expect(row).toMatchObject({ averageCost: null, stockValue: 20000 });

    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "out", reason: "count", qty: 9, date: now() });
    [row] = await listItemsWithStock(db, { businessId });
    expect(row).toMatchObject({ currentStock: -4, averageCost: null, stockValue: 0 });
  });

  it("keeps value-only rows out of the item's stock ledger", async () => {
    await buy(3, 100);
    await db
      .insert(stockLedger)
      .values({ businessId, warehouseId, itemId, changeQty: 0, valueDelta: 500, reason: "cost_revaluation" });
    const rows = await getItemLedger(db, { businessId, itemId });
    expect(rows.map((r) => r.reason)).toEqual(["purchase"]);
  });
});
