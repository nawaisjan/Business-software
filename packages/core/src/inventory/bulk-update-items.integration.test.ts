import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { bulkUpdateItems } from "./bulk-update-items";
import { getStockLevel } from "./get-stock-level";
import { listItemsWithStock } from "./list-items-with-stock";
import { insertRow } from "../lib/db";

describe("bulkUpdateItems (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cupId: string;
  let plateId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cup = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    cupId = cup!.id;
    const plate = await insertRow(db, items, { businessId, name: "Plate", salePrice: 80000 });
    plateId = plate!.id;
  });

  it("updates pricing for multiple items in one call", async () => {
    const count = await bulkUpdateItems(db, { businessId, warehouseId }, [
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
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 15 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(15);

    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: -3 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(12);
  });

  it("a zero stockAdjustment records no ledger entry", async () => {
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 0 }]);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(0);
  });

  it("can update pricing and stock for the same item in one call", async () => {
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, salePrice: 700, stockAdjustment: 5 }]);
    const rows = await listItemsWithStock(db, { businessId });
    expect(rows.find((r) => r.id === cupId)!.salePrice).toBe(70000);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(5);
  });
});
