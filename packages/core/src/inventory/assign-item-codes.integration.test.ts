import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { assignItemCodes } from "./assign-item-codes";
import { deleteItems } from "./item-bulk-actions";

describe("assignItemCodes (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let otherBusinessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" }))!.id;
    otherBusinessId = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
  });

  const add = async (name: string, sku: string | null, business = businessId) =>
    (await insertRow(db, items, { businessId: business, name, sku, salePrice: 100 }))!.id;
  const skuOf = async (id: string) => (await db.select({ sku: items.sku }).from(items).where(eq(items.id, id)))[0]!.sku;

  it("gives the next short code (1001…) to items without one and keeps existing codes", async () => {
    const cup = await add("Cup", null);
    const plate = await add("Plate", "5543");
    const result = await assignItemCodes(db, { businessId }, [cup, plate]);
    const cupCode = await skuOf(cup);
    expect(cupCode).toBe("1001");
    expect(await skuOf(plate)).toBe("5543");
    expect(result).toEqual(
      expect.arrayContaining([
        { id: cup, sku: cupCode },
        { id: plate, sku: "5543" },
      ]),
    );
    // Asking again never changes a code that may already be printed.
    await assignItemCodes(db, { businessId }, [cup]);
    expect(await skuOf(cup)).toBe(cupCode);
  });

  it("never touches another business's items or deleted items", async () => {
    const theirs = await add("Their cup", null, otherBusinessId);
    const gone = await add("Old cup", null);
    await deleteItems(db, { businessId }, [gone]);
    expect(await assignItemCodes(db, { businessId }, [theirs, gone])).toEqual([]);
    expect(await skuOf(theirs)).toBeNull();
    expect(await skuOf(gone)).toBeNull();
  });

  it("refuses an empty list", async () => {
    await expect(assignItemCodes(db, { businessId }, [])).rejects.toThrow("Select at least one item");
  });
});
