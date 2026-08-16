import { describe, it, expect, beforeEach } from "vitest";
import { businesses, branches } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createWarehouse } from "./create-warehouse";
import { listWarehouses } from "./list-warehouses";

describe("warehouses (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let branchId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
    const [branch] = await db.insert(branches).values({ businessId, name: "Main Branch" }).returning();
    branchId = branch!.id;
  });

  it("creates a standalone warehouse (no branch) and lists it", async () => {
    await createWarehouse(db, { businessId }, { name: "Central Warehouse" });
    const rows = await listWarehouses(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Central Warehouse");
    expect(rows[0]!.branchId).toBeNull();
  });

  it("creates a warehouse tied to a branch", async () => {
    const warehouse = await createWarehouse(db, { businessId }, { name: "Shop A Warehouse", branchId });
    expect(warehouse.branchId).toBe(branchId);
  });

  it("only lists warehouses for the given business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    await createWarehouse(db, { businessId }, { name: "Mine" });
    await createWarehouse(db, { businessId: otherBusiness!.id }, { name: "Theirs" });

    const rows = await listWarehouses(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Mine");
  });

  it("rejects an empty name", async () => {
    await expect(createWarehouse(db, { businessId }, { name: "" })).rejects.toThrow();
  });
});
