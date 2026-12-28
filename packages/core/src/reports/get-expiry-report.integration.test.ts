import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { voidPurchase } from "../invoice/void-purchase";
import { getExpiryReport } from "./get-expiry-report";
import { getAlerts } from "../alerts/alerts";
import { listItemBatches, updateBatch } from "../inventory/batches";
import { listItemsWithStock } from "../inventory/list-items-with-stock";

/** Expiry report, Home alert and the stock POS can't sell (plans/research/batches-and-expiry.md, step 3). */
describe("expiry report (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let distributorId: string;
  let panadolId: string;
  let brufenId: string;

  const DAY = 86_400_000;
  const asOf = Date.UTC(2026, 9, 15, 6);
  const SEP_2026 = Date.UTC(2026, 8, 30); // expired
  const OCT_2026 = Date.UTC(2026, 9, 31); // within 30 days
  const DEC_2026 = Date.UTC(2026, 11, 31); // within 90 days
  const AUG_2027 = Date.UTC(2027, 7, 31); // later

  const buy = (itemId: string, qty: number, batchNo: string, expiresOn: number, unitCost = 10, partyId = distributorId) =>
    createPurchase(
      db,
      { businessId, warehouseId },
      { partyId, date: asOf - 30 * DAY, items: [{ itemId, qty, unitCost, batch: { batchNo, expiresOn } }] },
    );
  const report = (window?: "expired" | "30" | "60" | "90") => getExpiryReport(db, { businessId, window, asOf });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shifa Pharmacy", businessType: "retail", trackBatches: true }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    distributorId = (await insertRow(db, parties, { businessId, name: "Ali Distributors", type: "supplier" }))!.id;
    panadolId = (await insertRow(db, items, { businessId, name: "Panadol 500mg", salePrice: 6000, hasBatch: true }))!.id;
    brufenId = (await insertRow(db, items, { businessId, name: "Brufen 400mg", salePrice: 9000, hasBatch: true }))!.id;
  });

  it("lists expired and soon-expiring batches still in stock, soonest first, with supplier and value", async () => {
    await buy(panadolId, 4, "OLD", SEP_2026, 10);
    await buy(panadolId, 6, "NEXT", OCT_2026, 20);
    await buy(brufenId, 3, "BR1", DEC_2026, 30);
    await buy(brufenId, 5, "LATER", AUG_2027, 30);
    const { rows, expired, soon } = await report();
    expect(rows.map((r) => [r.itemName, r.batchNo, r.state, r.qty, r.supplierName])).toEqual([
      ["Panadol 500mg", "OLD", "expired", 4, "Ali Distributors"],
      ["Panadol 500mg", "NEXT", "soon", 6, "Ali Distributors"],
      ["Brufen 400mg", "BR1", "soon", 3, "Ali Distributors"],
    ]);
    // Valued at the item's average cost: Panadol (4×10 + 6×20) / 10 = Rs 16 a strip.
    expect(rows.map((r) => r.value)).toEqual([6400, 9600, 9000]);
    expect(expired).toEqual({ count: 1, value: 6400 });
    expect(soon).toEqual({ count: 2, value: 18600 });
  });

  it("the window narrows what shows: expired only, or within 30 days", async () => {
    await buy(panadolId, 4, "OLD", SEP_2026);
    await buy(panadolId, 6, "NEXT", OCT_2026);
    await buy(brufenId, 3, "BR1", DEC_2026);
    expect((await report("expired")).rows.map((r) => r.batchNo)).toEqual(["OLD"]);
    expect((await report("30")).rows.map((r) => r.batchNo)).toEqual(["OLD", "NEXT"]);
  });

  it("a batch is good through the last day of its month, and expired the day after", async () => {
    await buy(panadolId, 2, "OCT", OCT_2026);
    const on = (at: number) => getExpiryReport(db, { businessId, window: "expired", asOf: at });
    expect((await on(OCT_2026 + 20 * 3_600_000)).rows).toEqual([]);
    expect((await on(OCT_2026 + DAY)).rows.map((r) => [r.batchNo, r.state])).toEqual([["OCT", "expired"]]);
  });

  it("leaves out batches with no stock left and deleted purchases", async () => {
    const bill = await buy(panadolId, 4, "OLD", SEP_2026);
    await buy(brufenId, 2, "BR1", OCT_2026);
    await voidPurchase(db, { businessId }, bill.id, { reason: "mistake" });
    expect((await report()).rows.map((r) => r.batchNo)).toEqual(["BR1"]);
  });

  it("the Home alert counts medicines, not batches: expired, and expiring within 90 days", async () => {
    await buy(panadolId, 4, "OLD", SEP_2026);
    await buy(panadolId, 6, "NEXT", OCT_2026);
    await buy(brufenId, 3, "BR1", DEC_2026);
    expect((await getAlerts(db, businessId, ["expiry"], asOf)).expiry).toEqual({ expired: 1, soon: 2 });
  });

  it("no alert when nothing expires within 90 days", async () => {
    await buy(panadolId, 4, "LATER", AUG_2027);
    expect((await getAlerts(db, businessId, ["expiry"], asOf)).expiry).toBeUndefined();
  });

  it("the item list tells POS what can't be sold: expired and stopped batches", async () => {
    await buy(panadolId, 4, "OLD", SEP_2026);
    await buy(panadolId, 6, "GOOD", AUG_2027);
    await buy(brufenId, 3, "RECALL", AUG_2027);
    const recall = (await listItemBatches(db, { businessId, itemId: brufenId })).batches[0]!;
    await updateBatch(db, businessId, { batchId: recall.id, batchNo: "RECALL", expiresOn: AUG_2027, stopped: true });
    const list = await listItemsWithStock(db, { businessId });
    const of = (id: string) => list.find((i) => i.id === id)!;
    expect([of(panadolId).currentStock, of(panadolId).cantSell]).toEqual([10, 4]);
    expect([of(brufenId).currentStock, of(brufenId).cantSell]).toEqual([3, 3]);

    // A shop not tracking batches sells as before.
    await db.update(businesses).set({ trackBatches: false }).where(eq(businesses.id, businessId));
    expect((await listItemsWithStock(db, { businessId })).every((i) => i.cantSell === 0)).toBe(true);
  });
});
