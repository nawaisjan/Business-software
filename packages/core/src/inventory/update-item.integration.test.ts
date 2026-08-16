import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { updateItem } from "./update-item";

describe("updateItem (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let itemId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
    const [item] = await db
      .insert(items)
      .values({ businessId, name: "Cup", salePrice: 60000, purchasePrice: 40000, openingStock: 50 })
      .returning();
    itemId = item!.id;
  });

  it("updates the editable fields and converts prices to paisa", async () => {
    const updated = await updateItem(db, { businessId }, itemId, {
      name: "Big Cup",
      salePrice: 700,
      purchasePrice: 450,
      minStockAlert: 10,
    });

    expect(updated.name).toBe("Big Cup");
    expect(updated.salePrice).toBe(70000);
    expect(updated.purchasePrice).toBe(45000);
    expect(updated.minStockAlert).toBe(10);
  });

  it("never touches openingStock — it isn't part of the editable input", async () => {
    const updated = await updateItem(db, { businessId }, itemId, { name: "Cup", salePrice: 600 });
    expect(updated.openingStock).toBe(50);
  });

  it("rejects an empty name", async () => {
    await expect(updateItem(db, { businessId }, itemId, { name: "", salePrice: 600 })).rejects.toThrow();
  });

  it("throws if the item belongs to another business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    await expect(
      updateItem(db, { businessId: otherBusiness!.id }, itemId, { name: "Hijacked", salePrice: 1 }),
    ).rejects.toThrow();
  });
});
