import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, accounts, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { enableSalesTax } from "../test-utils/sales-tax";
import { insertRow } from "../lib/db";
import { listTaxTypes } from "../tax/tax-types";
import { createParty } from "../ledger/create-party";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { voidPurchase } from "../invoice/void-purchase";
import { createPurchase } from "../invoice/create-purchase";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { getReturnablePurchase } from "../returns/get-returnable-purchase";
import { getSalesTaxRegister, getSalesTaxReport } from "./sales-tax-report";
import { voidReturn } from "../returns/void-return";

const now = Date.now();
const thisMonthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
const lastMonthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth() - 1, 1).getTime();
const lastMonth = { start: lastMonthStart, end: thisMonthStart - 1 };
const thisMonth = { start: thisMonthStart, end: now + 60_000 };
const inLastMonth = lastMonthStart + 2 * 86_400_000;

describe("sales tax report and registers (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soapId: string;
  let riceId: string;
  let customerId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    await enableSalesTax(db, businessId, 18); // tax added on top
    const exempt = (await listTaxTypes(db, { businessId })).find((t) => t.kind === "exempt")!;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000 })).id;
    riceId = (await insertRow(db, items, { businessId, name: "Rice", salePrice: 20000, taxTypeId: exempt.id })).id;
    customerId = (
      await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0, taxId: "3520212345671" })
    ).id;
    supplierId = (
      await createParty(db, { businessId }, { name: "Karachi Traders", type: "supplier", openingBalance: 0, taxId: "7654321-0" })
    ).id;
  });

  const ctx = () => ({ businessId, warehouseId });
  const sell = (date: number, lines: { itemId: string; qty: number; unitPrice: number }[]) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: 0 },
      { partyId: customerId, date, channel: "invoice", items: lines },
    );

  it("a month of sales, a later void, a return, a purchase and a debit note: per rate, 90% cap, to pay, and it matches the books", async () => {
    // Last month: Rs 1,000 of soap at 18% and Rs 1,000 of exempt rice; another soap bill voided this month.
    const first = await sell(inLastMonth, [
      { itemId: soapId, qty: 10, unitPrice: 100 },
      { itemId: riceId, qty: 5, unitPrice: 200 },
    ]);
    const later = await sell(inLastMonth + 1000, [{ itemId: soapId, qty: 1, unitPrice: 100 }]);
    const purchase = await createPurchase(db, ctx(), {
      partyId: supplierId,
      billNumber: "KT-9",
      date: inLastMonth,
      items: [{ itemId: soapId, qty: 20, unitCost: 50 }],
    });

    // This month: the void, a bill made and voided today (drops out), 2 soaps back, 5 soaps back to the supplier.
    await voidSale(db, { businessId }, later.id);
    const oops = await sell(now, [{ itemId: soapId, qty: 3, unitPrice: 100 }]);
    await voidSale(db, { businessId }, oops.id);
    const soapLine = (await getReturnableSale(db, businessId, first.id))!.lines.find((l) => l.itemId === soapId)!;
    await createSaleReturn(
      db,
      { ...ctx(), cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: first.id,
        date: now,
        refundMethod: "khata",
        lines: [{ saleItemId: soapLine.saleItemId, qty: 2, restock: true }],
      },
    );
    const boughtLine = (await getReturnablePurchase(db, businessId, purchase.id))!.lines[0]!;
    await createPurchaseReturn(
      db,
      { ...ctx(), cashAccountId: cashId },
      {
        purchaseId: purchase.id,
        date: now,
        refundMethod: "khata",
        lines: [{ purchaseItemId: boughtLine.purchaseItemId, qty: 5 }],
      },
    );

    const before = await getSalesTaxReport(db, businessId, lastMonth);
    expect(before.output).toEqual([
      { kind: "charged", rate: 1800, taxable: 110000, tax: 19800 },
      { kind: "exempt", rate: 0, taxable: 100000, tax: 0 },
    ]);
    expect(before.input).toEqual([{ kind: "charged", rate: 1800, taxable: 100000, tax: 18000 }]);
    // Input Rs 180 is capped at 90% of output Rs 198 = Rs 178.20; Rs 1.80 carries forward.
    expect(before).toMatchObject({
      outputTax: 19800,
      inputTax: 18000,
      claimable: 17820,
      capPercent: 90,
      carriedForward: 180,
      toPay: 1980,
    });
    expect(before.books).toEqual({ outputTax: 19800, inputTax: 18000 });

    const after = await getSalesTaxReport(db, businessId, thisMonth);
    // The void (−Rs 100 / −Rs 18) and the credit note (−Rs 200 / −Rs 36); today's made-and-voided bill isn't there.
    expect(after.output).toEqual([{ kind: "charged", rate: 1800, taxable: -30000, tax: -5400 }]);
    expect(after.input).toEqual([{ kind: "charged", rate: 1800, taxable: -25000, tax: -4500 }]);
    expect(after).toMatchObject({ outputTax: -5400, inputTax: -4500, claimable: -4500, carriedForward: 0, toPay: -900 });
    expect(after.books).toEqual({ outputTax: -5400, inputTax: -4500 });

    const sales = await getSalesTaxRegister(db, businessId, { register: "sales", ...thisMonth });
    expect(sales.more).toBe(false);
    // In date order: the credit note (dated `now`) came a moment before the void.
    expect(sales.lines.map((l) => [l.document, l.number, l.itemName, l.qty, l.value, l.tax])).toEqual([
      ["creditNote", "SR-A-000001", "Soap", -2, -20000, -3600],
      ["void", later.invoiceNumber, "Soap", -1, -10000, -1800],
    ]);
    expect(sales.lines[1]).toMatchObject({ partyName: "Ali", partyTaxId: "35202-1234567-1", rate: 1800, kind: "charged" });
    const bought = await getSalesTaxRegister(db, businessId, { register: "purchases", ...lastMonth });
    expect(bought.lines).toEqual([
      expect.objectContaining({
        document: "purchase",
        number: "KT-9",
        partyName: "Karachi Traders",
        partyTaxId: "7654321-0",
        qty: 20,
        value: 100000,
        tax: 18000,
      }),
    ]);
  });

  it("a purchase deleted in a later month stays in its month and comes back out on the day it was deleted", async () => {
    const bought = await createPurchase(db, ctx(), {
      partyId: supplierId,
      billNumber: "KT-7",
      date: inLastMonth,
      items: [{ itemId: soapId, qty: 20, unitCost: 50 }],
    });
    const oops = await createPurchase(db, ctx(), {
      partyId: supplierId,
      billNumber: "KT-8",
      date: now,
      items: [{ itemId: soapId, qty: 1, unitCost: 50 }],
    });
    await voidPurchase(db, { businessId }, bought.id, { reason: "mistake" });
    await voidPurchase(db, { businessId }, oops.id, { reason: "mistake" });
    const before = await getSalesTaxRegister(db, businessId, { register: "purchases", ...lastMonth });
    expect(before.lines.map((l) => [l.document, l.number, l.qty, l.tax])).toEqual([["purchase", "KT-7", 20, 18000]]);
    // This month: the delete takes the tax back out; a bill made and deleted this month nets to nothing.
    const after = await getSalesTaxRegister(db, businessId, { register: "purchases", ...thisMonth });
    expect(after.lines.map((l) => [l.document, l.number, l.qty, l.tax])).toEqual([["void", "KT-7", -20, -18000]]);
  });

  it("a sale return deleted in a later month stays in its month and comes back out on the day it was deleted", async () => {
    const sale = await sell(inLastMonth, [{ itemId: soapId, qty: 3, unitPrice: 100 }]);
    const line = (await getReturnableSale(db, businessId, sale.id))!.lines[0]!;
    const ret = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: sale.id,
        date: inLastMonth,
        refundMethod: "khata",
        lines: [{ saleItemId: line.saleItemId, qty: 2, restock: true }],
      },
    );
    await voidReturn(db, { businessId }, "sale", ret.id, { reason: "mistake" });
    const before = await getSalesTaxRegister(db, businessId, { register: "sales", ...lastMonth });
    expect(before.lines.map((l) => [l.document, l.qty, l.tax])).toEqual([
      ["invoice", 3, 5400],
      ["creditNote", -2, -3600],
    ]);
    const after = await getSalesTaxRegister(db, businessId, { register: "sales", ...thisMonth });
    expect(after.lines.map((l) => [l.document, l.number, l.qty, l.tax])).toEqual([["void", ret.returnNumber, 2, 3600]]);
    expect((await getSalesTaxReport(db, businessId, thisMonth)).books).toEqual({ outputTax: 3600, inputTax: 0 });
  });

  it("bills without sales tax aren't listed; bad periods and registers are refused", async () => {
    await createSale(
      db,
      { businessId, warehouseId, amountReceived: 0 },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: soapId, qty: 1, unitPrice: 100 }] },
    );
    await db.update(businesses).set({ salesTaxEnabled: false });
    await createSale(
      db,
      { businessId, warehouseId, amountReceived: 0 },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: soapId, qty: 1, unitPrice: 100 }] },
    );
    expect((await getSalesTaxRegister(db, businessId, { register: "sales", ...thisMonth })).lines).toHaveLength(1);
    await expect(getSalesTaxReport(db, businessId, { start: 5, end: 1 })).rejects.toThrow(/isn't valid/);
    await expect(getSalesTaxRegister(db, businessId, { register: "nope" as never, ...thisMonth })).rejects.toThrow(
      /can't be opened/,
    );
  });
});
