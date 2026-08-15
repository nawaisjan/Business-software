import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { bulkUpdateItems } from "./bulk-update-items";
import { getStockLevel } from "./get-stock-level";
import { listItemsWithStock } from "./list-items-with-stock";

describe("bulkUpdateItems (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let cupId: string;
  let plateId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
    const [cup] = await db.insert(items).values({ businessId, name: "Cup", salePrice: 50000 }).returning();
    cupId = cup!.id;
    const [plate] = await db.insert(items).values({ businessId, name: "Plate", salePrice: 80000 }).returning();
    plateId = plate!.id;
  });

  it("updates pricing for multiple items in one call", async () => {
    const count = bulkUpdateItems(db, { businessId, warehouseId }, [
      { itemId: cupId, salePrice: 600 },
      { itemId: plateId, salePrice: 900, purchasePrice: 500 },
    ]);

    expect(count).toBe(2);
    const rows = await listItemsWithStock(db, { businessId });
    expect(rows.find((r) => r.id === cupId)!.salePrice).toBe(60000);
    expect(rows.find((r) => r.id === plateId)!.salePrice).toBe(90000);
    expect(rows.find((r) => r.id === plateId)!.purchasePrice).toBe(50000);
  });

  it("records a stock adjustment as an append-only ledger entry, not a field mutation", async () => {
    bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 15 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(15);

    bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: -3 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(12);
  });

  it("a zero stockAdjustment records no ledger entry", async () => {
    bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 0 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(0);
  });

  it("can update pricing and stock for the same item in one call", async () => {
    bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, salePrice: 700, stockAdjustment: 5 }]);
    const rows = await listItemsWithStock(db, { businessId });
    expect(rows.find((r) => r.id === cupId)!.salePrice).toBe(70000);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(5);
  });
});
