import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createPurchase } from "./create-purchase";
import { listPurchases } from "./list-purchases";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getReturnablePurchase } from "../returns/get-returnable-purchase";
import { insertRow } from "../lib/db";

describe("listPurchases (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let supplierId: string;
  const day = new Date(2026, 5, 1).getTime();
  const range = { dateStart: day, dateEnd: day + 86_400_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Karachi Traders", type: "supplier", phone: "03001234567" }))!.id;
  });

  const buy = (opts: { qty: number; cost: number; paid?: number; billNumber?: string; partyId?: string | null; at?: number }) =>
    createPurchase(
      db,
      { businessId, warehouseId, amountPaid: opts.paid, payingAccountId: opts.paid ? cashId : undefined },
      {
        partyId: opts.partyId === undefined ? supplierId : opts.partyId,
        billNumber: opts.billNumber,
        date: opts.at ?? day + 1000,
        items: [{ itemId: cupId, qty: opts.qty, unitCost: opts.cost }],
      },
    );

  it("shows what was paid when bought and what went on the khata, newest first", async () => {
    await buy({ qty: 10, cost: 100, paid: 400, billNumber: "KT-1", at: day + 1000 });
    await buy({ qty: 5, cost: 100, paid: 500, partyId: null, at: day + 2000 });
    await buy({ qty: 2, cost: 100, billNumber: "KT-2", at: day + 3000 });

    const list = await listPurchases(db, { businessId, ...range });
    expect(list.rows.map((r) => [r.billNumber, r.partyName, r.total, r.paid, r.onCredit, r.paymentStatus])).toEqual([
      ["KT-2", "Karachi Traders", 20000, 0, 20000, "unpaid"],
      [null, null, 50000, 50000, 0, "paid"],
      ["KT-1", "Karachi Traders", 100000, 40000, 60000, "partial"],
    ]);
    expect(list).toMatchObject({ totalAmount: 170000, totalPaid: 90000, totalOnCredit: 80000, count: 3 });
  });

  it("nets returns: khata returns cut what's owed, cash back cuts what was paid", async () => {
    const credit = await buy({ qty: 10, cost: 100, paid: 200, billNumber: "KT-1" });
    const paidUp = await buy({ qty: 10, cost: 100, paid: 1000, billNumber: "KT-2" });
    const lineOf = async (id: string) => (await getReturnablePurchase(db, businessId, id))!.lines[0]!.purchaseItemId;
    const ctx = { businessId, warehouseId, cashAccountId: cashId };
    await createPurchaseReturn(db, ctx, {
      purchaseId: credit.id,
      date: day + 5000,
      refundMethod: "khata",
      lines: [{ purchaseItemId: await lineOf(credit.id), qty: 3 }],
    });
    await createPurchaseReturn(db, ctx, {
      purchaseId: paidUp.id,
      date: day + 5000,
      refundMethod: "cash",
      lines: [{ purchaseItemId: await lineOf(paidUp.id), qty: 2 }],
    });

    const byBill = new Map((await listPurchases(db, { businessId, ...range })).rows.map((r) => [r.billNumber, r]));
    // 1000 − 300 returned − 200 paid = 500 still on the khata.
    expect(byBill.get("KT-1")).toMatchObject({ returned: 30000, paid: 20000, onCredit: 50000 });
    // Paid 1000, got 200 back in cash: 800 paid for 800 kept.
    expect(byBill.get("KT-2")).toMatchObject({ returned: 20000, paid: 80000, onCredit: 0 });
  });

  it("filters by status, finds by bill number or supplier, sorts, and keeps to the range and the shop", async () => {
    await buy({ qty: 1, cost: 300, paid: 300, billNumber: "KT-100" });
    await buy({ qty: 1, cost: 100, billNumber: "XY-5" });
    await buy({ qty: 1, cost: 900, billNumber: "KT-200", at: day - 1 });
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "general_store" }))!.id;

    const search = async (s: string) => (await listPurchases(db, { businessId, ...range, search: s })).rows.map((r) => r.billNumber);
    expect(await search("kt-1")).toEqual(["KT-100"]);
    expect(await search("karachi")).toHaveLength(2);
    expect(await search("0300 1234")).toHaveLength(2);
    expect(await search("%")).toEqual([]);
    expect((await listPurchases(db, { businessId, ...range, statuses: ["unpaid"] })).rows.map((r) => r.billNumber)).toEqual(["XY-5"]);
    expect((await listPurchases(db, { businessId, ...range, sortBy: "amountAsc" })).rows.map((r) => r.total)).toEqual([10000, 30000]);
    expect((await listPurchases(db, { businessId: other, ...range })).count).toBe(0);
  });
});
