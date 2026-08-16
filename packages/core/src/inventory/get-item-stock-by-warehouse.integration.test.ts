import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getItemStockByWarehouse } from "./get-item-stock-by-warehouse";
import { recordStockChange } from "./record-stock-change";

describe("getItemStockByWarehouse (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseA: string;
  let warehouseB: string;
  let itemId: string;
  let otherItemId: string;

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
    const [otherItem] = await db.insert(items).values({ businessId, name: "Cup", salePrice: 5000 }).returning();
    otherItemId = otherItem!.id;
  });

  it("lists every warehouse with this item's stock in each, 0 where none has moved", async () => {
    await recordStockChange(db, { businessId, warehouseId: warehouseA, itemId, changeQty: 40, reason: "opening_stock" });
    // A different item's stock in warehouse B must not leak into this item's numbers.
    await recordStockChange(db, { businessId, warehouseId: warehouseB, itemId: otherItemId, changeQty: 99, reason: "opening_stock" });

    const rows = await getItemStockByWarehouse(db, { businessId, itemId });
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.warehouseId === warehouseA)?.stock).toBe(40);
    expect(rows.find((r) => r.warehouseId === warehouseB)?.stock).toBe(0);
  });
});
