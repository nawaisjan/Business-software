import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { getDashboardSummary } from "../dashboard/get-dashboard-summary";
import { getDayBook } from "./get-day-book";
import { getItemProfitSummary } from "./get-item-profit-summary";
import { insertRow } from "../lib/db";

describe("voided sales are excluded from totals (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;
  // Sales here are credit sales to a customer: a walk-in sale must be paid in full.
  let partyId: string;
  const dayStart = new Date(2026, 0, 15).getTime();
  const dayEnd = dayStart + 24 * 60 * 60 * 1000;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000, purchasePrice: 30000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;

    // One kept sale (2 × Rs 500) and one voided sale (3 × Rs 500), same day.
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "pos" },
    );
    const voided = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId, date: dayStart + 2000, items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "pos" },
    );
    await voidSale(db, { businessId }, voided.id);
  });

  it("dashboard today's sales counts only the kept sale", async () => {
    const summary = await getDashboardSummary(db, { businessId, todayStart: dayStart, todayEnd: dayEnd });
    expect(summary.todaySales).toBe(100000);
  });

  it("day book lists only the kept sale", async () => {
    const rows = await getDayBook(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(rows.map((r) => r.refNumber)).toEqual(["INV-1"]);
  });

  it("item profit summary counts only units from the kept sale", async () => {
    const summary = await getItemProfitSummary(db, { businessId, itemId, dateStart: dayStart, dateEnd: dayEnd });
    expect(summary.unitsSold).toBe(2);
    expect(summary.totalSales).toBe(100000);
    expect(summary.profit).toBe(100000 - 2 * 30000);
  });
});
