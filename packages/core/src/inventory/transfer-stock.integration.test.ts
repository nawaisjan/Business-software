import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { transferStock } from "./transfer-stock";
import { getStockLevel } from "./get-stock-level";
import { recordStockChange } from "./record-stock-change";

describe("transferStock (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseA: string;
  let warehouseB: string;
  let itemId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
    const [wa] = await db.insert(warehouses).values({ businessId, name: "Warehouse A" }).returning();
    warehouseA = wa!.id;
    const [wb] = await db.insert(warehouses).values({ businessId, name: "Warehouse B" }).returning();
    warehouseB = wb!.id;
    const [item] = await db.insert(items).values({ businessId, name: "Plate", salePrice: 10000 }).returning();
    itemId = item!.id;
  });

  it("moves stock from the source warehouse to the destination, total stock unchanged", async () => {
    await recordStockChange(db, {
      businessId,
      warehouseId: warehouseA,
      itemId,
      changeQty: 50,
      reason: "opening_stock",
    });
    expect(await getStockLevel(db, { businessId, itemId, warehouseId: warehouseA })).toBe(50);
    expect(await getStockLevel(db, { businessId, itemId })).toBe(50);

    transferStock(db, { businessId }, {
      itemId,
      fromWarehouseId: warehouseA,
      toWarehouseId: warehouseB,
      qty: 20,
      date: Date.now(),
    });

    expect(await getStockLevel(db, { businessId, itemId, warehouseId: warehouseA })).toBe(30);
    expect(await getStockLevel(db, { businessId, itemId, warehouseId: warehouseB })).toBe(20);
    // Transfers move stock, they never create or destroy it — total across every
    // warehouse must be exactly what it was before the transfer.
    expect(await getStockLevel(db, { businessId, itemId })).toBe(50);
  });

  it("rejects transferring a warehouse into itself", () => {
    expect(() =>
      transferStock(db, { businessId }, {
        itemId,
        fromWarehouseId: warehouseA,
        toWarehouseId: warehouseA,
        qty: 5,
        date: Date.now(),
      }),
    ).toThrow();
  });

  it("rejects a non-positive quantity", () => {
    expect(() =>
      transferStock(db, { businessId }, {
        itemId,
        fromWarehouseId: warehouseA,
        toWarehouseId: warehouseB,
        qty: 0,
        date: Date.now(),
      }),
    ).toThrow();
  });

  it("links the transfer_in row back to its transfer_out row via refId", async () => {
    const { outEntry, inEntry } = transferStock(db, { businessId }, {
      itemId,
      fromWarehouseId: warehouseA,
      toWarehouseId: warehouseB,
      qty: 10,
      date: Date.now(),
    });
    expect(inEntry.refType).toBe("transfer");
    expect(inEntry.refId).toBe(outEntry.id);
  });
});
