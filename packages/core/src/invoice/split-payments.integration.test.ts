import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getSaleReport } from "../reports/get-sale-report";
import { createSaleReturn } from "../returns/create-sale-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { listOpenExchangeCredits } from "../returns/list-open-exchange-credits";
import { insertRow } from "../lib/db";

describe("split payments and exchanges (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  let cupId: string;
  let customerId: string;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "JazzCash", type: "bank" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
  });

  const ctx = () => ({ businessId, warehouseId, cashAccountId: cashId });
  /** Walk-in by default; 3 cups @ 200 = Rs 600. */
  const sell = (payments: { accountId: string; amount: number }[], over: Record<string, unknown> = {}) =>
    createSale(db, ctx(), { partyId: null, date: now, channel: "pos", items: [{ itemId: cupId, qty: 3, unitPrice: 200 }], payments, ...over });
  const balance = (accountId: string) => getAccountBalance(db, { businessId, accountId });

  it("records each tender in its own account; change comes only out of cash", async () => {
    const sale = await sell([
      { accountId: bankId, amount: 250 },
      { accountId: cashId, amount: 500 },
    ]);
    expect(sale).toMatchObject({ paymentMode: "split", paymentStatus: "paid" });
    expect(await balance(bankId)).toBe(25000);
    expect(await balance(cashId)).toBe(35000); // 500 handed over, 150 change back
  });

  it("refuses card/bank above the bill, a walk-in short of the bill, and another business's account", async () => {
    await expect(sell([{ accountId: bankId, amount: 700 }])).rejects.toThrow("Change can only be given in cash");
    await expect(sell([{ accountId: cashId, amount: 300 }])).rejects.toThrow("walk-in sale must be paid in full");
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    const otherCash = (await insertRow(db, accounts, { businessId: other, name: "Cash", type: "cash" }))!.id;
    await expect(sell([{ accountId: otherCash, amount: 600 }])).rejects.toThrow("account doesn't exist");
  });

  it("a customer can pay part by tenders, the rest stays on the khata", async () => {
    const sale = await sell(
      [
        { accountId: bankId, amount: 100 },
        { accountId: cashId, amount: 100 },
      ],
      { partyId: customerId },
    );
    expect(sale).toMatchObject({ paymentMode: "split", paymentStatus: "partial" });
    expect(await getPartyBalance(db, { businessId, partyId: customerId })).toBe(40000);
  });

  it("stock leaves the warehouse chosen on the bill; another shop's warehouse is refused", async () => {
    const godown = (await insertRow(db, warehouses, { businessId, name: "Godown" }))!.id;
    await sell([{ accountId: cashId, amount: 600 }], { warehouseId: godown });
    const rows = await db.select().from(stockLedger).where(eq(stockLedger.reason, "sale"));
    expect(rows.map((r) => r.warehouseId)).toEqual([godown]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    const foreign = (await insertRow(db, warehouses, { businessId: other, name: "W" }))!.id;
    await expect(sell([{ accountId: cashId, amount: 600 }], { warehouseId: foreign })).rejects.toThrow("That godown doesn't exist.");
  });

  it("exchange: credit pays for the new bill, the customer pays the difference, and both bills balance", async () => {
    const original = await sell([{ accountId: cashId, amount: 600 }]);
    const ret = await createSaleReturn(
      db,
      { ...ctx(), allowWithoutReceipt: false },
      {
        saleId: original.id,
        date: now,
        refundMethod: "exchange",
        lines: [{ saleItemId: (await getReturnableSale(db, businessId, original.id))!.lines[0]!.saleItemId, qty: 2, restock: true }],
      },
    );
    expect(await balance(cashId)).toBe(60000); // no money moved on the return
    expect((await listOpenExchangeCredits(db, businessId)).map((c) => c.returnNumber)).toEqual([ret.returnNumber]);

    // New bill Rs 600 with Rs 400 credit: Rs 200 to pay.
    const next = await sell([{ accountId: cashId, amount: 200 }], { exchangeReturnId: ret.id });
    expect(next).toMatchObject({ paymentMode: "split", paymentStatus: "paid" });
    expect(await balance(cashId)).toBe(80000);

    const report = await getSaleReport(db, { businessId, dateStart: now - 1000, dateEnd: now + 1000 });
    expect(report.rows.map((r) => r.balance)).toEqual([0, 0]);
    await expect(sell([{ accountId: cashId, amount: 600 }], { exchangeReturnId: ret.id })).rejects.toThrow(
      `already used on sale ${next.invoiceNumber}`,
    );
    expect(await listOpenExchangeCredits(db, businessId)).toEqual([]);

    // Voiding the new bill frees the credit again.
    await voidSale(db, { businessId }, next.id);
    expect((await sell([{ accountId: cashId, amount: 200 }], { exchangeReturnId: ret.id })).paymentStatus).toBe("paid");
  });

  it("exchange credit bigger than the new bill: the difference is paid out in cash", async () => {
    const original = await sell([{ accountId: cashId, amount: 600 }]);
    const ret = await createSaleReturn(
      db,
      { ...ctx(), allowWithoutReceipt: false },
      {
        saleId: original.id,
        date: now,
        refundMethod: "exchange",
        lines: [{ saleItemId: (await getReturnableSale(db, businessId, original.id))!.lines[0]!.saleItemId, qty: 3, restock: true }],
      },
    );
    await expect(
      sell([{ accountId: cashId, amount: 10 }], { exchangeReturnId: ret.id, items: [{ itemId: cupId, qty: 1, unitPrice: 200 }] }),
    ).rejects.toThrow("already covers this bill");
    const next = await sell([], { exchangeReturnId: ret.id, items: [{ itemId: cupId, qty: 1, unitPrice: 200 }] });
    expect(next.paymentStatus).toBe("paid");
    expect(await balance(cashId)).toBe(60000 - 40000); // Rs 400 difference paid out
  });
});
