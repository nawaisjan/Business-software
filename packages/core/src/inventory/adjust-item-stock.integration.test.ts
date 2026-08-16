import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { adjustItemStock } from "./adjust-item-stock";
import { getStockLevel } from "./get-stock-level";

describe("adjustItemStock (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
    const [item] = await db.insert(items).values({ businessId, name: "Plate", salePrice: 10000 }).returning();
    itemId = item!.id;
  });

  it("'in' increases stock, 'out' decreases it, both as manual_adjustment", async () => {
    const inEntry = await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", qty: 30, date: Date.now() });
    expect(inEntry!.reason).toBe("manual_adjustment");
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(30);

    await adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "out", qty: 10, date: Date.now() });
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(20);
  });

  it("rejects a non-positive quantity", () => {
    expect(() =>
      adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", qty: 0, date: Date.now() }),
    ).toThrow();
  });
});
