import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, purchaseReturns } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { getCostPosition } from "../costing/stock-cost";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getDayBook } from "../reports/get-day-book";
import { createPurchaseReturn, type CreatePurchaseReturnContext } from "./create-purchase-return";
import { getReturnablePurchase } from "./get-returnable-purchase";
import { searchPurchases } from "./search-purchases";
import { insertRow } from "../lib/db";

describe("purchase returns (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let supplierId: string;
  let ctx: CreatePurchaseReturnContext;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Karachi Traders", type: "supplier" }))!.id;
    ctx = { businessId, warehouseId, cashAccountId: cashId };
  });

  /** 10 cups @ 100 then 10 @ 130 (average 115), the second on credit with Rs 500 paid. */
  const buyTwice = async () => {
    await createPurchase(db, { businessId, warehouseId }, { partyId: supplierId, date: now, items: [{ itemId: cupId, qty: 10, unitCost: 100 }] });
    return createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 500, payingAccountId: cashId },
      { partyId: supplierId, billNumber: "KT-778", date: now + 1, items: [{ itemId: cupId, qty: 10, unitCost: 130 }] },
    );
  };
  const lineOf = async (purchaseId: string) => (await getReturnablePurchase(db, businessId, purchaseId))!.lines[0]!;

  it("goods leave at the purchase rate and the supplier owes less on the khata", async () => {
    const purchase = await buyTwice();
    const before = await getCostPosition(db, businessId, cupId);
    const ret = await createPurchaseReturn(db, ctx, {
      purchaseId: purchase.id,
      date: now,
      refundMethod: "khata",
      lines: [{ purchaseItemId: (await lineOf(purchase.id)).purchaseItemId, qty: 4 }],
    });
    expect(ret).toMatchObject({ returnNumber: "PR-A-000001", total: 52000 });
    expect(await getCostPosition(db, businessId, cupId)).toEqual({ qty: before.qty - 4, value: before.value - 52000 });
    // Owed 1300 − 500 paid − 520 returned = 780 (+ the first purchase of 1000, unpaid).
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-(100000 + 130000 - 50000 - 52000));
  });

  it("cash back is capped at what was paid on that purchase", async () => {
    const purchase = await buyTwice();
    const line = (await lineOf(purchase.id)).purchaseItemId;
    await expect(
      createPurchaseReturn(db, ctx, { purchaseId: purchase.id, date: now, refundMethod: "cash", lines: [{ purchaseItemId: line, qty: 4 }] }),
    ).rejects.toThrow("Only Rs 500");
    const cashBefore = await getAccountBalance(db, { businessId, accountId: cashId });
    await createPurchaseReturn(db, ctx, { purchaseId: purchase.id, date: now, refundMethod: "cash", lines: [{ purchaseItemId: line, qty: 3 }] });
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(cashBefore + 39000);
  });

  it("never returns more than was bought, or more than is on the shelf", async () => {
    const purchase = await buyTwice();
    const line = (await lineOf(purchase.id)).purchaseItemId;
    await expect(
      createPurchaseReturn(db, ctx, { purchaseId: purchase.id, date: now, refundMethod: "khata", lines: [{ purchaseItemId: line, qty: 11 }] }),
    ).rejects.toThrow("Only 10 of Cup can still be returned");
    // Sell 15 of the 20 → only 5 left on the shelf.
    await createSale(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 15, unitPrice: 200 }] },
    );
    await expect(
      createPurchaseReturn(db, ctx, { purchaseId: purchase.id, date: now, refundMethod: "khata", lines: [{ purchaseItemId: line, qty: 6 }] }),
    ).rejects.toThrow("Only 5 of Cup in stock");
    expect(await db.select().from(purchaseReturns)).toHaveLength(0);
  });

  it("without the bill: supplier needed for khata, valued at the given cost", async () => {
    await buyTwice();
    const line = { itemId: cupId, qty: 2, unitCost: 110 };
    await expect(createPurchaseReturn(db, ctx, { date: now, refundMethod: "khata", lines: [line] })).rejects.toThrow("Choose a supplier");
    const before = await getCostPosition(db, businessId, cupId);
    const ret = await createPurchaseReturn(db, ctx, { partyId: supplierId, date: now, refundMethod: "khata", lines: [line] });
    expect(ret).toMatchObject({ purchaseId: null, total: 22000 });
    expect((await getCostPosition(db, businessId, cupId)).value).toBe(before.value - 22000);
  });

  it("finds purchases by bill number or supplier, and lists returns in the day book", async () => {
    const purchase = await buyTwice();
    expect((await searchPurchases(db, { businessId, query: "kt-77" })).map((p) => p.id)).toEqual([purchase.id]);
    expect(await searchPurchases(db, { businessId, query: "karachi" })).toHaveLength(2);
    expect((await searchPurchases(db, { businessId, query: "  " }))[0]!.id).toBe(purchase.id); // recent first
    const ret = await createPurchaseReturn(db, ctx, {
      purchaseId: purchase.id,
      date: now,
      refundMethod: "khata",
      lines: [{ purchaseItemId: (await lineOf(purchase.id)).purchaseItemId, qty: 1 }],
    });
    const book = await getDayBook(db, { businessId, dateStart: now - 1000, dateEnd: now + 1000 });
    expect(book.find((r) => r.type === "purchase_return")?.refNumber).toBe(ret.returnNumber);
  });
});
