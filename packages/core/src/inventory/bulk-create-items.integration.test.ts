import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { bulkCreateItems } from "./bulk-create-items";
import { getStockLevel } from "./get-stock-level";
import { listItemsWithStock } from "./list-items-with-stock";

describe("bulkCreateItems (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
  });

  it("creates every valid row and seeds opening stock", async () => {
    const result = bulkCreateItems(db, { businessId, warehouseId }, [
      { name: "Cup", salePrice: 500, openingStock: 10 },
      { name: "Plate", salePrice: 800, purchasePrice: 500, openingStock: 5 },
    ]);

    expect(result.createdCount).toBe(2);
    expect(result.errors).toHaveLength(0);

    const items = await listItemsWithStock(db, { businessId });
    expect(items).toHaveLength(2);
    const cup = items.find((i) => i.name === "Cup")!;
    expect(await getStockLevel(db, { businessId, itemId: cup.id, warehouseId })).toBe(10);
  });

  it("skips invalid rows but still creates the valid ones, reporting which row failed", async () => {
    const result = bulkCreateItems(db, { businessId, warehouseId }, [
      { name: "Cup", salePrice: 500 },
      { name: "", salePrice: 500 }, // invalid: empty name
      { name: "Bowl", salePrice: -10 }, // invalid: negative price
      { name: "Plate", salePrice: 800 },
    ]);

    expect(result.createdCount).toBe(2);
    expect(result.errors).toEqual([
      { row: 2, message: expect.any(String) },
      { row: 3, message: expect.any(String) },
    ]);

    const items = await listItemsWithStock(db, { businessId });
    expect(items.map((i) => i.name).sort()).toEqual(["Cup", "Plate"]);
  });

  it("coerces string-typed numeric cells (as spreadsheet parsing produces)", async () => {
    const result = bulkCreateItems(db, { businessId, warehouseId }, [
      { name: "Cup", salePrice: "500", openingStock: "10" },
    ]);

    expect(result.createdCount).toBe(1);
    const items = await listItemsWithStock(db, { businessId });
    expect(items[0]!.salePrice).toBe(50000);
  });
});
