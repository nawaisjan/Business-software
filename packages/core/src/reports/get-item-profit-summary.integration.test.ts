import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { getItemProfitSummary } from "./get-item-profit-summary";
import { insertRow } from "../lib/db";

describe("getItemProfitSummary (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;
  // Sales here are credit sales to a customer: a walk-in sale must be paid in full.
  let partyId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 60000, purchasePrice: 40000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  it("is all zero when nothing has been sold", async () => {
    const summary = await getItemProfitSummary(db, {
      businessId,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() + 1,
    });
    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0, unitsWithEstimatedCost: 0 });
  });

  it("sums units/sales and uses the cost stamped on each sale line", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 3, unitPrice: 600 }], channel: "invoice" },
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
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 600 }], channel: "invoice" },
    );

    const summary = await getItemProfitSummary(db, {
      businessId,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() - 1000 * 60 * 60 * 24,
    });

    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0, unitsWithEstimatedCost: 0 });
  });

  it("scopes to the given business", async () => {
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 600 }], channel: "invoice" },
    );

    const summary = await getItemProfitSummary(db, {
      businessId: otherBusiness!.id,
      itemId,
      dateStart: 0,
      dateEnd: Date.now() + 1,
    });
    expect(summary).toEqual({ unitsSold: 0, totalSales: 0, totalCost: 0, profit: 0, unitsWithEstimatedCost: 0 });
  });
});


