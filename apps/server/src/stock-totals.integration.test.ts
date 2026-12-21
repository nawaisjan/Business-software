import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { createTestDb, wrongStockTotals } from "@business-suite/core/test-utils";
import { items, stockLedger, stockTotals, warehouses } from "@business-suite/db/schema-mysql";
import { repairStockTotals, type MysqlDbClient } from "@business-suite/db/mysql";
import { buildServer } from "./app";
import { testClient } from "./test-client";

/** Ready stock totals with many writers at once, which only the server has. */
describe("stock totals (integration, MariaDB)", () => {
  let db: MysqlDbClient;
  let app: FastifyInstance;
  const { signUp } = testClient(() => app);

  beforeEach(async () => {
    db = (await createTestDb()) as unknown as MysqlDbClient;
    app = await buildServer({ db, authRateLimit: 1000 });
  });
  afterEach(() => app.close());

  async function shopWithItem(login?: string) {
    const businessId = (await signUp(login)).context.business.id;
    const [place] = await db.select().from(warehouses).where(eq(warehouses.businessId, businessId));
    const itemId = crypto.randomUUID();
    await db.insert(items).values({ id: itemId, businessId, name: "Soap", salePrice: 100 });
    const move = (changeQty: number) =>
      db.insert(stockLedger).values({
        id: crypto.randomUUID(),
        businessId,
        warehouseId: place!.id,
        itemId,
        changeQty,
        valueDelta: changeQty * 10,
        reason: "manual_adjustment",
      });
    const total = async () => (await db.select().from(stockTotals).where(eq(stockTotals.itemId, itemId)))[0];
    return { businessId, itemId, move, total };
  }

  it("loses nothing when many tills move the same item at the same moment", async () => {
    const shop = await shopWithItem();
    await Promise.all(Array.from({ length: 40 }, (_, i) => shop.move(i % 4 === 0 ? 10 : -1)));
    expect(await shop.total()).toMatchObject({ qty: 70, value: 700 });
  });

  it("puts wrong totals right while shops go on selling, and touches only the wrong shop", async () => {
    const [a, b] = [await shopWithItem(), await shopWithItem("0300-7654321")];
    await Promise.all([a.move(100), b.move(100)]);
    expect(await repairStockTotals(db)).toEqual([]);
    for (let round = 0; round < 10; round++) {
      await db.update(stockTotals).set({ qty: 5 }).where(eq(stockTotals.itemId, a.itemId));
      const sales = Array.from({ length: 6 }, (_, i) => (i % 2 ? a : b).move(-1));
      expect(await repairStockTotals(db)).toEqual([a.businessId]);
      await Promise.all(sales);
      expect(await wrongStockTotals()).toEqual([]);
    }
    expect(await a.total()).toMatchObject({ qty: 70 });
    expect(await b.total()).toMatchObject({ qty: 70 });
  });
});
