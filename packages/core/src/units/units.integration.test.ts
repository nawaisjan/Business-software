import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createUnit } from "./create-unit";
import { listUnits } from "./list-units";

describe("units (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "wholesale" }).returning();
    businessId = business!.id;
  });

  it("creates a unit and lists it", async () => {
    await createUnit(db, { businessId }, { name: "Carton" });
    const rows = await listUnits(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Carton");
  });

  it("only lists units for the given business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    await createUnit(db, { businessId }, { name: "Mine" });
    await createUnit(db, { businessId: otherBusiness!.id }, { name: "Theirs" });

    const rows = await listUnits(db, { businessId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Mine");
  });

  it("rejects an empty name", async () => {
    await expect(createUnit(db, { businessId }, { name: "" })).rejects.toThrow();
  });
});
