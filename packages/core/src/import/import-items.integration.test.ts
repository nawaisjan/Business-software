import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { importItems } from "./import-items";
import { getStockLevel } from "../inventory/get-stock-level";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { insertRow } from "../lib/db";

describe("importItems (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
  });

  it("creates every valid row and seeds opening stock", async () => {
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Cup", salePrice: 500, openingStock: 10 },
        { name: "Plate", salePrice: 800, purchasePrice: 500, openingStock: 5 },
      ],
      "skip",
    );

    expect(result.created).toBe(2);
    expect(result.errors).toHaveLength(0);

    const items = await listItemsWithStock(db, { businessId });
    expect(items).toHaveLength(2);
    const cup = items.find((i) => i.name === "Cup")!;
    expect(await getStockLevel(db, { businessId, itemId: cup.id, warehouseId })).toBe(10);
  });

  it("skips invalid rows but still creates the valid ones, reporting which row failed", async () => {
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Cup", salePrice: 500 },
        { name: "", salePrice: 500 }, // invalid: empty name
        { name: "Bowl", salePrice: -10 }, // invalid: negative price
        { name: "Plate", salePrice: 800 },
      ],
      "skip",
    );

    expect(result.created).toBe(2);
    expect(result.errors).toEqual([
      { row: 2, message: expect.any(String) },
      { row: 3, message: expect.any(String) },
    ]);

    const items = await listItemsWithStock(db, { businessId });
    expect(items.map((i) => i.name).sort()).toEqual(["Cup", "Plate"]);
  });

  it("coerces string-typed numeric cells (as spreadsheet parsing produces)", async () => {
    const result = await importItems(db, { businessId, warehouseId }, [{ name: "Cup", salePrice: "500", openingStock: "10" }], "skip");

    expect(result.created).toBe(1);
    const items = await listItemsWithStock(db, { businessId });
    expect(items[0]!.salePrice).toBe(50000);
  });

  it("duplicates by SKU or name: skip leaves them, update changes details but never stock", async () => {
    await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Cup", sku: "C-1", salePrice: 500, purchasePrice: 300, openingStock: 10 },
        { name: "Plate", salePrice: 800 },
      ],
      "skip",
    );
    const again = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Mug", sku: " c-1 ", salePrice: 600, openingStock: 50 }, // same SKU
        { name: "  PLATE ", salePrice: 900 }, // same name
        { name: "Bowl", salePrice: 100 },
      ],
      "skip",
    );
    expect(again).toMatchObject({ created: 1, updated: 0, skipped: 2, errors: [] });

    const updated = await importItems(db, { businessId, warehouseId }, [{ name: "Mug", sku: "C-1", salePrice: 600, openingStock: 50 }], "update");
    expect(updated).toMatchObject({ created: 0, updated: 1, skipped: 0 });
    const items = await listItemsWithStock(db, { businessId });
    const mug = items.find((i) => i.sku === "C-1")!;
    expect(mug).toMatchObject({ name: "Mug", salePrice: 60000, purchasePrice: 30000, currentStock: 10 });
    expect(items).toHaveLength(3);
  });

  it("a repeated row in the same file is reported, not imported twice", async () => {
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Cup", salePrice: 500 },
        { name: "cup", salePrice: 600 },
      ],
      "update",
    );
    expect(result).toMatchObject({ created: 1, errors: [{ row: 2, message: "Same item as an earlier row in this file" }] });
  });

  it("never matches another business's items", async () => {
    await importItems(db, { businessId, warehouseId }, [{ name: "Cup", salePrice: 500 }], "skip");
    const other = await insertRow(db, businesses, { name: "Other", businessType: "other" });
    const otherWh = await insertRow(db, warehouses, { businessId: other!.id, name: "Main" });
    expect((await importItems(db, { businessId: other!.id, warehouseId: otherWh!.id }, [{ name: "Cup", salePrice: 1 }], "update")).created).toBe(1);
  });
});
