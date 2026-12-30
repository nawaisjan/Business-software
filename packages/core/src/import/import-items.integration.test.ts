import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items as itemsTable, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { importItems } from "./import-items";
import { getStockLevel } from "../inventory/get-stock-level";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { insertRow } from "../lib/db";
import { archiveItemListEntry, listItemList, saveItemListEntry } from "../item-lists/item-lists";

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

  it("reads the Formula column: spelled the shop's way, blank keeps it, a bad one is a row error", async () => {
    const first = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Panadol Extra", salePrice: 40, formula: "Paracetamol 500mg + Caffeine 65mg" },
        { name: "Calpol", salePrice: 30, formula: "paracetamol 120 mg/5ml" },
        { name: "Odd", salePrice: 10, formula: "Paracetamol 500mg + paracetamol 650mg" },
      ],
      "skip",
    );
    expect(first.created).toBe(2);
    expect(first.errors).toEqual([{ row: 3, message: "paracetamol is in the formula twice." }]);
    const formulaOf = async (name: string) =>
      (await db.select({ formula: itemsTable.formula }).from(itemsTable).where(eq(itemsTable.name, name)))[0]?.formula;
    expect(await formulaOf("Panadol Extra")).toBe("Paracetamol 500mg + Caffeine 65mg");
    expect(await formulaOf("Calpol")).toBe("Paracetamol 120 mg/5ml");
    // Updating: a blank cell keeps the formula, a filled one replaces it.
    await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Panadol Extra", salePrice: 45 },
        { name: "Calpol", salePrice: 30, formula: "Paracetamol 250mg/5ml" },
      ],
      "update",
    );
    expect(await formulaOf("Panadol Extra")).toBe("Paracetamol 500mg + Caffeine 65mg");
    expect(await formulaOf("Calpol")).toBe("Paracetamol 250mg/5ml");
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

  describe("unit and category cells", () => {
    const listNames = async (kind: "categories" | "units") => (await listItemList(db, businessId, kind)).map((e) => e.name).sort();
    const itemNamed = async (name: string) => (await db.select().from(itemsTable).where(eq(itemsTable.name, name)))[0]!;
    const entryId = async (kind: "categories" | "units", name: string) => (await listItemList(db, businessId, kind)).find((e) => e.name === name)!.id;

    it("uses the shop's own entries (any case, extra spaces) and adds missing ones once", async () => {
      await saveItemListEntry(db, businessId, { kind: "units", name: "Piece" });
      const result = await importItems(
        db,
        { businessId, warehouseId },
        [
          { name: "Pan", salePrice: 2800, unit: "  piece ", category: "Cookware" },
          { name: "Dinner Set", salePrice: 8500, unit: "Set", category: "Dinner  sets" },
          { name: "Tea Set", salePrice: 3200, unit: "SET", category: "cookware" },
          { name: "Loose", salePrice: 10 },
        ],
        "skip",
      );

      expect(result).toMatchObject({ created: 4, errors: [] });
      expect(await listNames("units")).toEqual(["Piece", "Set"]);
      expect(await listNames("categories")).toEqual(["Cookware", "Dinner sets"]);
      expect(await itemNamed("Pan")).toMatchObject({
        unitId: await entryId("units", "Piece"),
        categoryId: await entryId("categories", "Cookware"),
      });
      expect(await itemNamed("Tea Set")).toMatchObject({
        unitId: await entryId("units", "Set"),
        categoryId: await entryId("categories", "Cookware"),
      });
      expect(await itemNamed("Loose")).toMatchObject({ unitId: null, categoryId: null });
    });

    it("update fills them in on existing items; blank cells keep what's there", async () => {
      await importItems(
        db,
        { businessId, warehouseId },
        [
          { name: "Kettle", salePrice: 3500 },
          { name: "Spoon", salePrice: 1200 },
        ],
        "skip",
      );
      await importItems(db, { businessId, warehouseId }, [{ name: "Kettle", salePrice: 3500, unit: "Piece", category: "Appliances" }], "update");
      const unitId = await entryId("units", "Piece");
      expect(await itemNamed("Kettle")).toMatchObject({ unitId, categoryId: await entryId("categories", "Appliances") });

      await importItems(db, { businessId, warehouseId }, [{ name: "Kettle", salePrice: 3600 }], "update");
      expect(await itemNamed("Kettle")).toMatchObject({ salePrice: 360000, unitId });
    });

    it("an archived entry is reported on its row, not reused or added again", async () => {
      const set = await saveItemListEntry(db, businessId, { kind: "units", name: "Set" });
      await archiveItemListEntry(db, businessId, { kind: "units", id: set.id, archived: true });
      const result = await importItems(
        db,
        { businessId, warehouseId },
        [
          { name: "Cup", salePrice: 500, unit: "set" },
          { name: "Plate", salePrice: 800 },
        ],
        "skip",
      );
      expect(result).toMatchObject({ created: 1, errors: [{ row: 1, message: expect.stringContaining("archived") }] });
      expect(await listNames("units")).toEqual(["Set"]);
    });

    it("a skipped duplicate adds nothing to the lists", async () => {
      await importItems(db, { businessId, warehouseId }, [{ name: "Cup", salePrice: 500 }], "skip");
      await importItems(db, { businessId, warehouseId }, [{ name: "Cup", salePrice: 500, unit: "Box", category: "Mugs" }], "skip");
      expect(await listNames("units")).toEqual([]);
      expect(await listNames("categories")).toEqual([]);
    });

    it("never uses another business's entries", async () => {
      const other = await insertRow(db, businesses, { name: "Other", businessType: "other" });
      await saveItemListEntry(db, other!.id, { kind: "units", name: "Set" });
      await importItems(db, { businessId, warehouseId }, [{ name: "Cup", salePrice: 500, unit: "Set" }], "skip");
      expect(await itemNamed("Cup")).toMatchObject({ unitId: await entryId("units", "Set") });
      expect(await listNames("units")).toEqual(["Set"]);
    });
  });
});
