import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { setItemImage } from "./set-item-image";
import { getItemImage } from "./get-item-image";

describe("item image (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let itemId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
    const [item] = await db.insert(items).values({ businessId, name: "Plate", salePrice: 10000 }).returning();
    itemId = item!.id;
  });

  it("is null for an item with no image", async () => {
    expect(await getItemImage(db, { businessId, itemId })).toBeNull();
  });

  it("round-trips a stored image buffer exactly", async () => {
    const image = Buffer.from([1, 2, 3, 4, 250, 251, 252]);
    await setItemImage(db, { businessId }, { itemId, image });

    const stored = await getItemImage(db, { businessId, itemId });
    expect(stored).not.toBeNull();
    expect(Buffer.compare(stored!, image)).toBe(0);
  });

  it("clears the image when set to null", async () => {
    await setItemImage(db, { businessId }, { itemId, image: Buffer.from([1]) });
    await setItemImage(db, { businessId }, { itemId, image: null });

    expect(await getItemImage(db, { businessId, itemId })).toBeNull();
  });

  it("scopes to the given business — throws if the item belongs to another business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    await expect(
      setItemImage(db, { businessId: otherBusiness!.id }, { itemId, image: Buffer.from([1]) }),
    ).rejects.toThrow();
  });
});
