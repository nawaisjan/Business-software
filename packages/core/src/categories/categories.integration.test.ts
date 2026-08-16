import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createCategory } from "./create-category";
import { listCategories } from "./list-categories";

describe("categories (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
  });

  it("creates a category and lists it", async () => {
    await createCategory(db, { businessId }, { name: "Crockery" });
    const rows = await listCategories(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Crockery");
  });

  it("only lists categories for the given business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    await createCategory(db, { businessId }, { name: "Mine" });
    await createCategory(db, { businessId: otherBusiness!.id }, { name: "Theirs" });

    const rows = await listCategories(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Mine");
  });

  it("rejects an empty name", async () => {
    await expect(createCategory(db, { businessId }, { name: "" })).rejects.toThrow();
  });
});
