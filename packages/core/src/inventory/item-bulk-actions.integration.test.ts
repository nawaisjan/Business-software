import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, categories, items, itemPackings, units, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { bulkUpdateItems } from "./bulk-update-items";
import { deleteItems, restoreItems, setItemsCategory } from "./item-bulk-actions";
import { listItemsWithStock } from "./list-items-with-stock";
import { findItemByCode } from "./find-item-by-code";
import { getStockSummary } from "../reports/get-stock-summary";
import { getReorderList } from "./get-reorder-list";
import { importItems } from "../import/import-items";
import { customItemId, ensureCustomItem } from "./custom-item";

describe("item bulk actions (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cupId: string;
  let plateId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", sku: "CUP-1", salePrice: 50000, minStockAlert: 5 }))!.id;
    plateId = (await insertRow(db, items, { businessId, name: "Plate", sku: "PL-1", salePrice: 80000 }))!.id;
  });

  const names = async (deleted?: boolean) => (await listItemsWithStock(db, { businessId, deleted })).map((i) => i.name);

  it("deletes items without stock: gone from the list, the scanner, the stock summary and reorder", async () => {
    expect((await getReorderList(db, businessId)).map((r) => r.itemId)).toContain(cupId);
    const result = await deleteItems(db, { businessId }, [cupId]);
    expect(result).toEqual({ deleted: [{ id: cupId, name: "Cup" }], withStock: [] });
    expect(await names()).toEqual(["Plate"]);
    expect(await names(true)).toEqual(["Cup"]);
    expect(await findItemByCode(db, businessId, "CUP-1")).toBeNull();
    expect((await getStockSummary(db, businessId)).totalItems).toBe(1);
    // Cup was "out" (0 of 5) before; a deleted item is never suggested for reordering.
    expect((await getReorderList(db, businessId)).map((r) => r.itemId)).not.toContain(cupId);
  });

  it("leaves items that still have stock (positive or negative) and deletes the rest", async () => {
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 3 }]);
    const result = await deleteItems(db, { businessId }, [cupId, plateId]);
    expect(result.deleted.map((d) => d.id)).toEqual([plateId]);
    expect(result.withStock).toEqual([{ id: cupId, name: "Cup", qty: 3 }]);
    expect(await names()).toEqual(["Cup"]);

    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: -5 }]);
    expect((await deleteItems(db, { businessId }, [cupId])).withStock).toEqual([{ id: cupId, name: "Cup", qty: -2 }]);
  });

  it("deleting again or another business's item changes nothing", async () => {
    await deleteItems(db, { businessId }, [cupId]);
    expect((await deleteItems(db, { businessId }, [cupId])).deleted).toEqual([]);

    const otherId = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    expect(await deleteItems(db, { businessId: otherId }, [plateId])).toEqual({ deleted: [], withStock: [] });
    expect(await restoreItems(db, { businessId: otherId }, [cupId])).toBe(0);
    expect(await names()).toEqual(["Plate"]);
  });

  it("never deletes the Other item behind custom bill lines", async () => {
    await ensureCustomItem(db, businessId);
    expect((await deleteItems(db, { businessId }, [customItemId(businessId)])).deleted).toEqual([]);
  });

  it("a pack barcode of a deleted item isn't found either", async () => {
    const unitId = (await insertRow(db, units, { businessId, name: "Carton" }))!.id;
    await insertRow(db, itemPackings, { businessId, itemId: cupId, unitId, factor: 12, barcode: "CUP-CTN" });
    expect(await findItemByCode(db, businessId, "CUP-CTN")).not.toBeNull();
    await deleteItems(db, { businessId }, [cupId]);
    expect(await findItemByCode(db, businessId, "CUP-CTN")).toBeNull();
  });

  it("restore brings items back everywhere", async () => {
    await deleteItems(db, { businessId }, [cupId, plateId]);
    expect(await restoreItems(db, { businessId }, [cupId])).toBe(1);
    expect(await names()).toEqual(["Cup"]);
    expect(await findItemByCode(db, businessId, "CUP-1")).not.toBeNull();
    expect(await restoreItems(db, { businessId }, [cupId])).toBe(0);
  });

  it("import adds a deleted item again as a new item instead of updating the hidden one", async () => {
    await deleteItems(db, { businessId }, [cupId]);
    const result = await importItems(db, { businessId, warehouseId }, [{ name: "Cup", sku: "CUP-1", salePrice: 600 }], "update");
    expect(result).toMatchObject({ created: 1, updated: 0 });
    expect(await names()).toEqual(["Cup", "Plate"]);
    const [old] = await db.select().from(items).where(eq(items.id, cupId));
    expect(old!.salePrice).toBe(50000);
  });

  it("sets or clears the category of many items, refusing unknown or archived categories", async () => {
    const kitchen = (await insertRow(db, categories, { businessId, name: "Kitchen" }))!.id;
    expect(await setItemsCategory(db, { businessId }, { itemIds: [cupId, plateId], categoryId: kitchen })).toBe(2);
    expect((await listItemsWithStock(db, { businessId })).every((i) => i.categoryId === kitchen)).toBe(true);

    expect(await setItemsCategory(db, { businessId }, { itemIds: [cupId], categoryId: null })).toBe(1);
    expect((await listItemsWithStock(db, { businessId })).find((i) => i.id === cupId)!.categoryId).toBeNull();

    await expect(setItemsCategory(db, { businessId }, { itemIds: [cupId], categoryId: "nope" })).rejects.toThrow(
      "Category not found",
    );
    const old = (await insertRow(db, categories, { businessId, name: "Old", archivedAt: Date.now() }))!.id;
    await expect(setItemsCategory(db, { businessId }, { itemIds: [cupId], categoryId: old })).rejects.toThrow("archived");
    const otherId = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    const theirs = (await insertRow(db, categories, { businessId: otherId, name: "Theirs" }))!.id;
    await expect(setItemsCategory(db, { businessId }, { itemIds: [cupId], categoryId: theirs })).rejects.toThrow(
      "Category not found",
    );
  });

  it("needs at least one item", async () => {
    await expect(deleteItems(db, { businessId }, [])).rejects.toThrow("Select at least one item");
  });
});
