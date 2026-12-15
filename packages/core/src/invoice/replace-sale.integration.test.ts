import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, sales } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { replaceSale } from "./replace-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";
import type { CreateSaleInput } from "../validation/sale.schema";
import { createSaleReturn } from "../returns/create-sale-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { editTenders } from "./edit-tenders";
import { getSaleDetail } from "./get-sale-detail";
import { recordSalePayment } from "./record-sale-payment";

describe("replaceSale (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cash = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cash!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  function original() {
    return createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
  }

  it("voids the original and posts the corrected sale; all ledgers reflect only the new sale", async () => {
    const first = await original();

    const replacement = await replaceSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2", amountReceived: 300, receivingAccountId: cashAccountId },
      first.id,
      { partyId, date: Date.now(), items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "invoice" },
    );

    const firstAfter = (await db.select().from(sales).where(eq(sales.id, first.id)))[0]!;
    expect(firstAfter.voidedAt).not.toBeNull();
    expect(replacement.voidedAt).toBeNull();
    expect(await getStockLevel(db, { businessId, itemId })).toBe(-3);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(150000 - 30000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(30000);
  });

  it("leaves the original untouched when the corrected sale is invalid", async () => {
    const first = await original();

    await expect(
      replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, first.id, {
        partyId,
        date: Date.now(),
        items: [],
        channel: "invoice",
      }),
    ).rejects.toThrow();

    const firstAfter = (await db.select().from(sales).where(eq(sales.id, first.id)))[0]!;
    expect(firstAfter.voidedAt).toBeNull();
    expect(await getStockLevel(db, { businessId, itemId })).toBe(-2);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000 - 40000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(40000);
  });

  it("rolls back the new sale when the original was already voided", async () => {
    const first = await original();
    await voidSale(db, { businessId }, first.id);
    const salesBefore = (await db.select().from(sales)).length;

    await expect(
      replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, first.id, {
        partyId,
        date: Date.now(),
        items: [{ itemId, qty: 1, unitPrice: 500 }],
        channel: "invoice",
      }),
    ).rejects.toThrow(/already deleted/);

    expect((await db.select().from(sales)).length).toBe(salesBefore);
    expect(await getStockLevel(db, { businessId, itemId })).toBe(0);
  });

  it("refuses to replace a sale from another business", async () => {
    const first = await original();
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });

    await expect(
      replaceSale(db, { businessId: other!.id, warehouseId, invoiceNumber: "X-1" }, first.id, {
        partyId: null,
        date: Date.now(),
        items: [{ itemId, qty: 1, unitPrice: 500 }],
        channel: "invoice",
      }),
    ).rejects.toThrow(/not found/i);
    expect((await db.select().from(sales).where(eq(sales.id, first.id)))[0]!.voidedAt).toBeNull();
  });

  describe("an edit starts from the money that really came in", () => {
    let bankId: string;
    const ctx = () => ({ businessId, warehouseId, cashAccountId });
    const open = () => [
      { id: cashAccountId, type: "cash" },
      { id: bankId, type: "bank" },
    ];
    const sell = (over: Partial<CreateSaleInput>) =>
      createSale(db, ctx(), {
        partyId,
        date: Date.now(),
        items: [{ itemId, qty: 2, unitPrice: 500 }],
        channel: "invoice",
        ...over,
      });
    const detail = async (saleId: string) => (await getSaleDetail(db, { businessId, saleId }))!;

    beforeEach(async () => {
      bankId = (await insertRow(db, accounts, { businessId, name: "Meezan", type: "bank" }))!.id;
    });

    it("a partly paid customer bill, saved again unchanged, owes the same and takes no new cash", async () => {
      const first = await sell({ payments: [{ accountId: cashAccountId, amount: 400 }] });
      const tenders = editTenders(await detail(first.id), open());
      expect(tenders).toEqual([{ accountId: cashAccountId, amount: 400 }]);

      const next = await replaceSale(db, ctx(), first.id, {
        partyId,
        date: Date.now(),
        items: [{ itemId, qty: 2, unitPrice: 500 }],
        channel: "invoice",
        payments: tenders.map((t) => ({ accountId: t.accountId, amount: t.amount! })),
      });
      expect((await detail(next.id)).owed).toBe(60000);
      expect(await getPartyBalance(db, { businessId, partyId })).toBe(60000);
      expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(40000);
    });

    it("a payment collected later counts as paid; a bill all on khata starts at 0, not at the full bill", async () => {
      const first = await sell({ payments: [] });
      expect(editTenders(await detail(first.id), open())).toEqual([{ accountId: cashAccountId, amount: 0 }]);
      await recordSalePayment(db, { businessId }, { saleId: first.id, amount: 250.5, accountId: bankId, date: Date.now() });
      expect(editTenders(await detail(first.id), open())).toEqual([{ accountId: bankId, amount: 250.5 }]);
    });

    it("a walk-in bill keeps its account and follows the new total; split, cash takes the rest", async () => {
      const byBank = await sell({ partyId: null, payments: [{ accountId: bankId, amount: 1000 }] });
      expect(editTenders(await detail(byBank.id), open())).toEqual([{ accountId: bankId }]);
      const split = await sell({
        partyId: null,
        payments: [
          { accountId: cashAccountId, amount: 300 },
          { accountId: bankId, amount: 700 },
        ],
      });
      const tenders = editTenders(await detail(split.id), open());
      expect(tenders).toHaveLength(2);
      expect(tenders).toEqual(expect.arrayContaining([{ accountId: cashAccountId }, { accountId: bankId, amount: 700 }]));
    });

    it("money in an account that is closed now is shown as cash, added to the cash there was", async () => {
      const sale = await sell({
        payments: [
          { accountId: cashAccountId, amount: 100 },
          { accountId: bankId, amount: 200 },
        ],
      });
      expect(editTenders(await detail(sale.id), open().slice(0, 1))).toEqual([{ accountId: cashAccountId, amount: 300 }]);
    });

    it("return credit used on the bill is named, and the edit can use it again", async () => {
      const bought = await sell({ partyId: null, payments: [{ accountId: cashAccountId, amount: 1000 }] });
      const ret = await createSaleReturn(
        db,
        { ...ctx(), allowWithoutReceipt: false },
        {
          saleId: bought.id,
          date: Date.now(),
          refundMethod: "exchange",
          lines: [
            { saleItemId: (await getReturnableSale(db, businessId, bought.id))!.lines[0]!.saleItemId, qty: 1, restock: true },
          ],
        },
      );
      const swap = await sell({
        partyId: null,
        exchangeReturnId: ret.id,
        payments: [{ accountId: cashAccountId, amount: 500 }],
      });
      const before = await detail(swap.id);
      expect(before.exchangeReturn).toEqual({ id: ret.id, number: ret.returnNumber });

      const next = await replaceSale(db, ctx(), swap.id, {
        partyId: null,
        date: Date.now(),
        items: [{ itemId, qty: 2, unitPrice: 500 }],
        channel: "invoice",
        exchangeReturnId: before.exchangeReturn!.id,
        payments: [{ accountId: cashAccountId, amount: 500 }],
      });
      expect(await detail(next.id)).toMatchObject({ exchangeCredit: 50000, exchangeReturn: { id: ret.id } });
      // Rs 1,000 for the first bill and Rs 500 for the second: the edit took nothing more.
      expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(150000);
    });
  });
});
