import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, accounts, users, ledgerEvents } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { recordSalePayment } from "./record-sale-payment";
import { getSaleDetail } from "./get-sale-detail";
import { createParty } from "../ledger/create-party";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { createSaleReturn } from "../returns/create-sale-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { updateBillSettings } from "../settings/update-business-profile";
import { enableSalesTax } from "../test-utils/sales-tax";

const DAY = 86_400_000;

/** What a printed bill needs from a saved sale (plans/research/bills.md). */
describe("bill data and bill settings (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let walletId: string;
  let cupId: string;
  let cashierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    walletId = (await insertRow(db, accounts, { businessId, name: "JazzCash", type: "bank" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    cashierId = (await insertRow(db, users, { businessId, name: "Sana", role: "cashier", pinHash: "x" }))!.id;
  });

  const ctx = () => ({ businessId, warehouseId, cashAccountId: cashId, createdBy: cashierId });
  /** 3 cups @ Rs 200 = Rs 600. */
  const sell = (payments: { accountId: string; amount: number }[], over: Record<string, unknown> = {}) =>
    createSale(db, ctx(), {
      partyId: null,
      date: Date.now(),
      channel: "pos",
      items: [{ itemId: cupId, qty: 3, unitPrice: 200 }],
      payments,
      ...over,
    });
  const detail = async (saleId: string) => (await getSaleDetail(db, { businessId, saleId }))!;

  it("a taxed bill: how it charged tax, each line's rule, discount share, tax and amount, and the customer's NTN or CNIC", async () => {
    await enableSalesTax(db, businessId, 18);
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0, taxId: "1234567-8" });
    const sale = await sell([], { partyId: ali.id, channel: "invoice", discountFlat: 100 });
    const bill = await detail(sale.id);
    expect(bill).toMatchObject({ pricesIncludeTax: false, partyTaxId: "1234567-8", tax: 9000 });
    // Rs 600 − Rs 100 discount = Rs 500 without tax; 18% = Rs 90.
    expect(bill.lines).toEqual([
      expect.objectContaining({ lineTotal: 60000, discount: 10000, taxRate: 1800, taxKind: "charged", tax: 9000, amount: 59000 }),
    ]);
  });

  it("a walk-in bill: channel, time, cashier, and each tender by account (change already taken out of cash)", async () => {
    const sale = await sell([
      { accountId: walletId, amount: 250 },
      { accountId: cashId, amount: 500 },
    ]);
    const bill = await detail(sale.id);
    expect(bill).toMatchObject({
      channel: "pos",
      cashierName: "Sana",
      voidedAt: null,
      exchangeCredit: 0,
      partyBalanceBefore: null,
    });
    expect(bill.createdAt).toBeGreaterThan(0);
    expect(bill.payments).toEqual(
      expect.arrayContaining([
        { accountId: walletId, accountName: "JazzCash", accountType: "bank", amount: 25000 },
        { accountId: cashId, accountName: "Cash", accountType: "cash", amount: 35000 },
      ]),
    );
    expect(bill.payments).toHaveLength(2);
  });

  it("a khata customer's previous balance counts everything before the bill, never the bill's own entries", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1_000 });
    await recordPartyPayment(
      db,
      { businessId },
      { partyId: party.id, accountId: cashId, direction: "in", amount: 300, date: Date.now() },
    );
    const sale = await sell([{ accountId: cashId, amount: 100 }], { partyId: party.id });
    // Later: a payment against this bill, even backdated, and another bill. Neither changes "before".
    await recordSalePayment(db, { businessId }, { saleId: sale.id, accountId: cashId, amount: 200, date: Date.now() - 5 * DAY });
    await sell([], { partyId: party.id });
    const bill = await detail(sale.id);
    expect(bill.partyBalanceBefore).toBe(70_000);
    expect(bill.payments).toEqual([{ accountId: cashId, accountName: "Cash", accountType: "cash", amount: 30_000 }]);
  });

  it("an entry saved in the same millisecond as the bill came before it; one a millisecond later didn't", async () => {
    const party = await createParty(db, { businessId }, { name: "Tie", type: "customer", openingBalance: 0 });
    const sale = await sell([], { partyId: party.id });
    await db.insert(ledgerEvents).values([
      { businessId, partyId: party.id, amountDelta: 500, refType: "adjustment", refId: "same-ms", createdAt: sale.createdAt },
      { businessId, partyId: party.id, amountDelta: 900, refType: "adjustment", refId: "later", createdAt: sale.createdAt + 1 },
    ]);
    expect((await detail(sale.id)).partyBalanceBefore).toBe(500);
  });

  it("a customer with no history starts at zero; a customer in advance shows a negative balance", async () => {
    const fresh = await createParty(db, { businessId }, { name: "New", type: "customer", openingBalance: 0 });
    expect((await detail((await sell([], { partyId: fresh.id })).id)).partyBalanceBefore).toBe(0);
    const advance = await createParty(db, { businessId }, { name: "Advance", type: "customer", openingBalance: -500 });
    expect((await detail((await sell([], { partyId: advance.id })).id)).partyBalanceBefore).toBe(-50_000);
  });

  it("an exchange bill shows the return's credit; the cash paid out shows as a negative tender", async () => {
    const original = await sell([{ accountId: cashId, amount: 600 }]);
    const ret = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: original.id,
        date: Date.now(),
        refundMethod: "exchange",
        lines: [
          { saleItemId: (await getReturnableSale(db, businessId, original.id))!.lines[0]!.saleItemId, qty: 3, restock: true },
        ],
      },
    );
    const next = await sell([], { exchangeReturnId: ret.id, items: [{ itemId: cupId, qty: 1, unitPrice: 200 }] });
    const bill = await detail(next.id);
    expect(bill.exchangeCredit).toBe(60_000);
    // What came back is on the bill it came back from, not on the one it paid for.
    expect([(await detail(original.id)).returned, bill.returned]).toEqual([60_000, 0]);
    expect(bill.payments).toEqual([{ accountId: cashId, accountName: "Cash", accountType: "cash", amount: -40_000 }]);
  });

  it("a voided sale says so; a sale with no cashier on record has none", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        partyId: null,
        date: Date.now(),
        channel: "invoice",
        items: [{ itemId: cupId, qty: 1, unitPrice: 200 }],
        payments: [{ accountId: cashId, amount: 200 }],
      },
    );
    await voidSale(db, { businessId }, sale.id);
    const bill = await detail(sale.id);
    expect(bill.voidedAt).toBeGreaterThan(0);
    expect(bill).toMatchObject({ channel: "invoice", cashierName: null });
  });

  it("another shop's sale isn't found", async () => {
    const sale = await sell([{ accountId: cashId, amount: 600 }]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    expect(await getSaleDetail(db, { businessId: other, saleId: sale.id })).toBeNull();
  });

  it("a line's description is saved trimmed, read back with the bill, and blank or left out is none", async () => {
    const line = { itemId: cupId, qty: 1, unitPrice: 200 };
    const sale = await sell([{ accountId: cashId, amount: 800 }], {
      items: [
        { ...line, description: "  Red, 1 year warranty " },
        { ...line, description: "   " },
        line,
        { name: "Plastic bag", qty: 1, unitPrice: 200, description: "Large" },
      ],
    });
    expect((await detail(sale.id)).lines.map((l) => [l.itemName, l.description])).toEqual([
      ["Cup", "Red, 1 year warranty"],
      ["Cup", null],
      ["Cup", null],
      ["Plastic bag", "Large"],
    ]);
  });

  it("a description over 200 characters is refused", async () => {
    const items = [{ itemId: cupId, qty: 1, unitPrice: 200, description: "x".repeat(201) }];
    await expect(sell([{ accountId: cashId, amount: 200 }], { items })).rejects.toThrow(/under 200 characters/);
  });

  describe("bill settings", () => {
    it("profit while billing is off for a new shop; it saves on and off, and a save without it leaves it as it was", async () => {
      const base = { billLanguage: "en" as const, billShowLogo: true, billShowBalance: true };
      const [shop] = await db.select().from(businesses);
      expect(shop!.showSaleProfit).toBe(false);
      expect((await updateBillSettings(db, businessId, { ...base, showSaleProfit: true })).showSaleProfit).toBe(true);
      expect((await updateBillSettings(db, businessId, base)).showSaleProfit).toBe(true);
      expect((await updateBillSettings(db, businessId, { ...base, showSaleProfit: false })).showSaleProfit).toBe(false);
    });

    it("extra item fields are off for a new shop, save one by one, and a save without them leaves them", async () => {
      const base = { billLanguage: "en" as const, billShowLogo: true, billShowBalance: true };
      const [shop] = await db.select().from(businesses);
      expect(shop).toMatchObject({ billLineCode: false, billLineCategory: false, billLineDescription: false });
      const withCode = await updateBillSettings(db, businessId, { ...base, billLineCode: true });
      expect(withCode).toMatchObject({ billLineCode: true, billLineCategory: false });
      const both = await updateBillSettings(db, businessId, { ...base, billLineCategory: true });
      expect(both).toMatchObject({ billLineCode: true, billLineCategory: true });
      expect(await updateBillSettings(db, businessId, base)).toMatchObject({ billLineCode: true, billLineCategory: true });
      expect(await updateBillSettings(db, businessId, { ...base, billLineCode: false })).toMatchObject({ billLineCode: false });
      const withNote = await updateBillSettings(db, businessId, { ...base, billLineDescription: true });
      expect(withNote).toMatchObject({ billLineCode: false, billLineCategory: true, billLineDescription: true });
    });

    it("saves header, footer, language and switches; blank text prints nothing", async () => {
      const saved = await updateBillSettings(db, businessId, {
        billHeader: "  Wholesale & Retail  ",
        billFooter: "Goods once sold will not be taken back.\nNo return without bill.",
        billLanguage: "ur",
        billShowLogo: false,
        billShowBalance: false,
      });
      expect(saved).toMatchObject({
        billHeader: "Wholesale & Retail",
        billFooter: "Goods once sold will not be taken back.\nNo return without bill.",
        billLanguage: "ur",
        billShowLogo: false,
        billShowBalance: false,
      });
      const cleared = await updateBillSettings(db, businessId, {
        billHeader: " ",
        billFooter: "",
        billLanguage: "en",
        billShowLogo: true,
        billShowBalance: true,
      });
      expect(cleared).toMatchObject({ billHeader: null, billFooter: null, billLanguage: "en" });
    });

    it("new shops print in English with the logo and the khata balance", async () => {
      const [shop] = await db.select().from(businesses);
      expect(shop).toMatchObject({
        billLanguage: "en",
        billShowLogo: true,
        billShowBalance: true,
        billHeader: null,
        billFooter: null,
      });
    });

    it("refuses text that's too long and a language bills can't print in", async () => {
      const base = { billLanguage: "en" as const, billShowLogo: true, billShowBalance: true };
      await expect(updateBillSettings(db, businessId, { ...base, billFooter: "x".repeat(501) })).rejects.toThrow(
        "under 500 characters",
      );
      await expect(updateBillSettings(db, businessId, { ...base, billHeader: "x".repeat(121) })).rejects.toThrow(
        "under 120 characters",
      );
      await expect(updateBillSettings(db, businessId, { ...base, billLanguage: "ps" as never })).rejects.toThrow();
    });
  });
});
