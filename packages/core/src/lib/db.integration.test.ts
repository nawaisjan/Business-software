import { describe, it, expect, beforeEach } from "vitest";
import { businesses, categories } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, withTransaction } from "./db";

describe("withTransaction", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
  });
  const count = async () => (await db.select().from(categories)).length;
  const add = (tx: typeof db, name: string) => insertRow(tx, categories, { businessId, name });

  it("commits together, or rolls everything back on an error", async () => {
    await withTransaction(db, async (tx) => {
      await add(tx, "A");
      await add(tx, "B");
    });
    await expect(
      withTransaction(db, async (tx) => {
        await add(tx, "C");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await count()).toBe(2);
  });

  it("a nested call is a savepoint: its failure undoes only its own work", async () => {
    await withTransaction(db, async (tx) => {
      await add(tx, "outer");
      await expect(
        withTransaction(tx, async (inner) => {
          await add(inner, "inner");
          throw new Error("inner failed");
        }),
      ).rejects.toThrow("inner failed");
    });
    expect((await db.select().from(categories)).map((c) => c.name)).toEqual(["outer"]);
  });

  it("concurrent transactions on one connection queue up instead of interleaving", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        withTransaction(db, async (tx) => {
          await add(tx, `c${i}`);
          if (i % 5 === 0) throw new Error(`fail ${i}`);
          await add(tx, `c${i}-second`);
        }),
      ),
    );
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(4);
    // 16 succeeded with both rows; the 4 failures left nothing behind.
    expect(await count()).toBe(32);
  });

  it("insertRow returns the stored row with defaults filled in", async () => {
    const row = await insertRow(db, categories, { businessId, name: "Tea" });
    expect(row).toMatchObject({ businessId, name: "Tea" });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
