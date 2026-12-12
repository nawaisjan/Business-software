import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items, units, warehouses, runAsWriter } from "@business-suite/db";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { findItemByCode } from "./find-item-by-code";
import { nextItemCode } from "./item-codes";
import { deleteItems, restoreItems } from "./item-bulk-actions";
import { importItems } from "../import/import-items";

describe("item codes (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let piece: string;
  let carton: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    piece = (await insertRow(db, units, { businessId, name: "Piece" })).id;
    carton = (await insertRow(db, units, { businessId, name: "Carton" })).id;
  });

  const add = (name: string, sku?: string, extra: object = {}) =>
    createItem(db, { businessId, warehouseId }, { name, sku, salePrice: 100, openingStock: 0, ...extra });
  const edit = (id: string, name: string, sku?: string) => updateItem(db, { businessId }, id, { name, sku, salePrice: 100 });

  it("refuses a code another item has, whatever the letter case, and names that item", async () => {
    await add("Tea Cup", "TC-12");
    await expect(add("Mug", "tc-12")).rejects.toThrow("Code tc-12 is already on Tea Cup. Use another code.");
    // A scan finds it in any case.
    expect((await findItemByCode(db, businessId, "tc-12"))?.item.name).toBe("Tea Cup");
  });

  it("treats pack barcodes as codes too, both ways", async () => {
    await add("Biscuit", "B1", { unitId: piece, packs: [{ unitId: carton, factor: 12, barcode: "8960001" }] });
    await expect(add("Rusk", "8960001")).rejects.toThrow("already on Biscuit");
    await expect(add("Rusk", "R1", { unitId: piece, packs: [{ unitId: carton, factor: 6, barcode: "b1" }] })).rejects.toThrow(
      "Barcode b1 already belongs to Biscuit",
    );
  });

  it("edit: a new code is checked, an unchanged one is not (old items sharing a code can still be saved)", async () => {
    const cup = await add("Cup", "5543");
    const plate = await add("Plate");
    await expect(edit(plate.id, "Plate", "5543")).rejects.toThrow("already on Cup");
    // Two items that already share a code (from before this check).
    await db.update(items).set({ sku: "5543" }).where(eq(items.id, plate.id));
    await expect(edit(plate.id, "Plate (big)", "5543")).resolves.toMatchObject({ name: "Plate (big)", sku: "5543" });
    // Clearing a code; leaving it out keeps it.
    expect((await edit(cup.id, "Cup", "")).sku).toBeNull();
    expect((await updateItem(db, { businessId }, plate.id, { name: "Plate", salePrice: 100 })).sku).toBe("5543");
  });

  it("a deleted item's code is free for a new item; restoring it then is refused", async () => {
    const old = await add("Old cup", "777");
    await deleteItems(db, { businessId }, [old.id]);
    await add("New cup", "777");
    await expect(restoreItems(db, { businessId }, [old.id])).rejects.toThrow("Code 777 is already on New cup");
  });

  it("import: a row whose code belongs to another item is an error; matching by code still updates", async () => {
    await add("Cup", "5543", { unitId: piece, packs: [{ unitId: carton, factor: 12, barcode: "999" }] });
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Cup renamed", sku: "5543", salePrice: 120 },
        { name: "Bowl", sku: "999", salePrice: 50 },
      ],
      "update",
    );
    expect(result.updated).toBe(1);
    expect(result.errors).toEqual([{ row: 2, message: "Code 999 is already on Cup renamed" }]);
  });

  it("Make code: the first free number from 1001, skipping typed and deleted codes; long codes don't move it", async () => {
    expect(await nextItemCode(db, businessId)).toBe("1001");
    await add("Cup", "1001");
    await add("Plate", "1002"); // typed by hand
    await add("Tea", "8964000123457"); // a packet barcode
    await add("Mug", "5543"); // the shop's own code
    expect(await nextItemCode(db, businessId)).toBe("1003");
    const gone = await add("Bowl", "1003");
    await deleteItems(db, { businessId }, [gone.id]);
    expect(await nextItemCode(db, businessId)).toBe("1004");
  });

  it("Make code on another till uses its letter, so offline tills never clash", async () => {
    await add("Cup", "1001");
    const onTillB = () => runAsWriter({ userId: null, deviceCode: "B" }, () => nextItemCode(db, businessId));
    expect(await onTillB()).toBe("B1001");
    await runAsWriter({ userId: null, deviceCode: "B" }, () => add("Plate", "B1001"));
    expect(await onTillB()).toBe("B1002");
    expect(await nextItemCode(db, businessId)).toBe("1002");
  });
});
