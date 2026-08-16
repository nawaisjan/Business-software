import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { getItemProfitSummary } from "./get-item-profit-summary";

describe("getItemProfitSummary (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
    const [item] = await db
      .insert(items)
      .values({ businessId, name: "Cup", salePrice: 60000, purchasePrice: 40000 })
      .returning();
    itemId = item!.id;
  });

  it("is all zero when nothing has been sold", async () => {
    const summary = await getItemProfitSummary(db, {
      businessId,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() + 1,
    });
    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0 });
  });

  it("sums units/sales and derives cost from the item's current purchase price", async () => {
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 3, unitPrice: 600 }], channel: "invoice" },
    );

    const summary = await getItemProfitSummary(db, {
      businessId,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() + 1,
    });

    expect(summary.unitsSold).toBe(3);
    expect(summary.totalSales).toBe(180000);
    expect(summary.totalCost).toBe(120000);
    expect(summary.profit).toBe(60000);
  });

  it("excludes sales outside the given date range", async () => {
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 600 }], channel: "invoice" },
    );

    const summary = await getItemProfitSummary(db, {
      businessId,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() - 1000 * 60 * 60 * 24,
    });

    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0 });
  });

  it("scopes to the given business", async () => {
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 600 }], channel: "invoice" },
    );

    const summary = await getItemProfitSummary(db, {
      businessId: otherBusiness!.id,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() + 1,
    });
    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0 });
  });
});


