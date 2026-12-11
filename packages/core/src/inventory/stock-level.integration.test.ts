import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getStockLevel } from "./get-stock-level";
import { recordStockChange } from "./record-stock-change";
import { insertRow } from "../lib/db";

describe("stock ledger (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let itemId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;

    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;

    const otherWarehouse = await insertRow(db, warehouses, { businessId, name: "Secondary" });
    otherWarehouseId = otherWarehouse!.id;

    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
  });

  it("is zero for an item with no recorded movements", async () => {
    const level = await getStockLevel(db, { businessId, itemId, warehouseId });
    expect(level).toBe(0);
  });

  it("sums every movement instead of tracking a mutable balance", async () => {
    await recordStockChange(db, {
      businessId,
      warehouseId,
      itemId,
      changeQty: 100,
      reason: "opening_stock",
    });
    await recordStockChange(db, {
      businessId,
      warehouseId,
      itemId,
      changeQty: -3,
      reason: "sale",
      refType: "sale",
      refId: "sale-1",
    });
    await recordStockChange(db, {
      businessId,
      warehouseId,
      itemId,
      changeQty: 20,
      reason: "purchase",
      refType: "purchase",
      refId: "purchase-1",
    });

    const level = await getStockLevel(db, { businessId, itemId, warehouseId });
    expect(level).toBe(117);
  });

  it("keeps stock scoped per warehouse", async () => {
    await recordStockChange(db, {
      businessId,
      warehouseId,
      itemId,
      changeQty: 50,
      reason: "opening_stock",
    });
    await recordStockChange(db, {
      businessId,
      warehouseId: otherWarehouseId,
      itemId,
      changeQty: 10,
      reason: "opening_stock",
    });

    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(50);
    expect(await getStockLevel(db, { businessId, itemId, warehouseId: otherWarehouseId })).toBe(10);
    expect(await getStockLevel(db, { businessId, itemId })).toBe(60);
  });

  it("never lets two 'offline devices' overwrite each other — both movements survive", async () => {
    // Simulates two devices each recording a sale for the same item while both were
    // offline, then both sets of events landing in the same ledger after sync.
    await recordStockChange(db, {
      businessId,
      warehouseId,
      itemId,
      changeQty: 100,
      reason: "opening_stock",
    });
    await Promise.all([
      recordStockChange(db, { businessId, warehouseId, itemId, changeQty: -1, reason: "sale", refId: "device-a-sale" }),
      recordStockChange(db, { businessId, warehouseId, itemId, changeQty: -1, reason: "sale", refId: "device-b-sale" }),
    ]);

    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(98);
  });
});
