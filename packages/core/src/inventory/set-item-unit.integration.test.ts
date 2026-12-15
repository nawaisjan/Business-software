import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, itemPackings, items, units } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { customItemId, ensureCustomItem } from "./custom-item";
import { deleteItems } from "./item-bulk-actions";
import { setItemUnit } from "./set-item-unit";

/** Written by every edit, for syncing. */
const STAMPS = ["version", "updatedAt", "updatedBy"];

describe("setItemUnit (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let soapId: string;
  let bagId: string;

  const addUnit = async (name: string, extra: { businessId?: string; archivedAt?: number } = {}) =>
    (await insertRow(db, units, { businessId, name, ...extra }))!.id;
  const soap = async () => (await db.select().from(items).where(eq(items.id, soapId)))[0]!;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    soapId = (await insertRow(db, items, {
      businessId,
      name: "Soap",
      sku: "S-1",
      salePrice: 5000,
      purchasePrice: 4000,
      minStockAlert: 5,
    }))!.id;
    bagId = await addUnit("Bag");
  });

  it("sets the unit and nothing else on the item", async () => {
    const before = await soap();
    expect(await setItemUnit(db, { businessId }, { itemId: soapId, unitId: bagId, currentUnitId: null })).toEqual({
      itemName: "Soap",
      unitId: bagId,
      unitName: "Bag",
      changed: true,
    });
    const after = await soap();
    const changed = Object.keys(after).filter((k) => after[k as keyof typeof after] !== before[k as keyof typeof before]);
    expect(changed.filter((k) => !STAMPS.includes(k))).toEqual(["unitId"]);
  });

  it("changes a unit the person saw; keeps one set elsewhere meanwhile and says which", async () => {
    await setItemUnit(db, { businessId }, { itemId: soapId, unitId: bagId, currentUnitId: null });
    const box = await addUnit("Box");
    // A bill still showing no unit: the other till's Bag stays.
    expect(await setItemUnit(db, { businessId }, { itemId: soapId, unitId: box, currentUnitId: null })).toMatchObject({
      unitName: "Bag",
      changed: false,
    });
    expect((await soap()).unitId).toBe(bagId);

    expect(await setItemUnit(db, { businessId }, { itemId: soapId, unitId: box, currentUnitId: bagId })).toMatchObject({
      unitName: "Box",
      changed: true,
    });
    expect(await soap()).toMatchObject({ unitId: box, salePrice: 5000, purchasePrice: 4000 });
    // The same one again writes nothing.
    expect((await setItemUnit(db, { businessId }, { itemId: soapId, unitId: box, currentUnitId: box })).changed).toBe(false);
  });

  it("refuses an unknown, archived or another shop's unit", async () => {
    const otherId = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    const theirs = await addUnit("Theirs", { businessId: otherId });
    const old = await addUnit("Old", { archivedAt: Date.now() });
    const set = (unitId: string) => setItemUnit(db, { businessId }, { itemId: soapId, unitId, currentUnitId: null });
    await expect(set("nope")).rejects.toThrow("no longer exists");
    await expect(set(theirs)).rejects.toThrow("no longer exists");
    await expect(set(old)).rejects.toThrow("archived");
    expect((await soap()).unitId).toBeNull();
  });

  it("refuses the unit of one of the item's packs", async () => {
    await insertRow(db, itemPackings, { businessId, itemId: soapId, unitId: bagId, factor: 12 });
    await expect(setItemUnit(db, { businessId }, { itemId: soapId, unitId: bagId, currentUnitId: null })).rejects.toThrow(
      "different unit",
    );
  });

  it("refuses another shop's item, a deleted item and the Other item", async () => {
    const otherId = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(
      setItemUnit(db, { businessId: otherId }, { itemId: soapId, unitId: bagId, currentUnitId: null }),
    ).rejects.toThrow("Item not found");
    await ensureCustomItem(db, businessId);
    await expect(
      setItemUnit(db, { businessId }, { itemId: customItemId(businessId), unitId: bagId, currentUnitId: null }),
    ).rejects.toThrow("Item not found");
    await deleteItems(db, { businessId }, [soapId]);
    await expect(setItemUnit(db, { businessId }, { itemId: soapId, unitId: bagId, currentUnitId: null })).rejects.toThrow(
      "Item not found",
    );
  });
});
