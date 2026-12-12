import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items, parties, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createAccount } from "../accounts/create-account";
import { transferMoney } from "../accounts/transfer-money";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { recordPartyPayment, deletePartyPayment } from "../ledger/record-party-payment";
import { createExpense } from "../expenses/expenses";
import { getAccountStatement } from "./get-account-statement";

const DAY = 86_400_000;

describe("getAccountStatement (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  let cupId: string;
  let aliId: string;
  let millsId: string;
  // The period is "yesterday": entries before it make the opening balance.
  const start = Date.now() - 2 * DAY;
  const end = Date.now() - DAY;
  const at = (n: number) => start + n * 60_000;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await createAccount(db, { businessId }, { name: "Cash In Hand", type: "cash" })).id;
    bankId = (await createAccount(db, { businessId }, { name: "Meezan", type: "bank" })).id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    aliId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    millsId = (await insertRow(db, parties, { businessId, name: "Mills", type: "supplier" }))!.id;
  });

  const statement = () => getAccountStatement(db, { businessId, accountId: bankId, dateStart: start, dateEnd: end });
  const pay = (amount: number, date: number) =>
    recordPartyPayment(db, { businessId }, { partyId: aliId, accountId: bankId, direction: "in", amount, date });

  it("opening = everything before the period; each row has the balance after it; closing and totals add up", async () => {
    await pay(1000, start - DAY); // before the period
    await pay(500, at(1));
    await transferMoney(db, { businessId }, { fromAccountId: bankId, toAccountId: cashId, amount: 200, date: at(2) });
    await pay(50, end + 1); // after the period

    const s = await statement();
    expect(s.openingBalance).toBe(100000);
    expect(s.rows.map((r) => [r.amountDelta, r.runningBalance])).toEqual([
      [50000, 150000],
      [-20000, 130000],
    ]);
    expect(s).toMatchObject({ closingBalance: 130000, totalIn: 50000, totalOut: 20000 });
    // Other accounts' entries never show.
    expect(s.rows.every((r) => r.reason !== "Moved from Meezan")).toBe(true);
  });

  it("each row says what it came from: sale, purchase, khata payment, expense; a transfer has no source", async () => {
    await createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId, invoiceNumber: "INV-7" },
      {
        partyId: aliId,
        date: at(1),
        channel: "invoice",
        items: [{ itemId: cupId, qty: 1, unitPrice: 200 }],
        payments: [{ accountId: bankId, amount: 200 }],
      },
    );
    await pay(300, at(2));
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 100 },
      {
        partyId: millsId,
        billNumber: "B-3",
        date: at(3),
        items: [{ itemId: cupId, qty: 1, unitCost: 100 }],
        payingAccountId: bankId,
      },
    );
    await createExpense(db, { businessId }, { amount: 50, category: "Rent", accountId: bankId, date: at(4) });
    await transferMoney(db, { businessId }, { fromAccountId: bankId, toAccountId: cashId, amount: 10, date: at(5) });

    // Every row is dated like its bill (all yesterday, entered today), so they fall in the period, in order.
    const rows = (await statement()).rows;
    expect(rows.map((r) => r.date)).toEqual([at(1), at(2), at(3), at(4), at(5)]);
    expect(rows.map((r) => r.source)).toEqual([
      { opens: "sale", id: expect.any(String), label: "INV-7 · Ali" },
      { opens: "party", id: aliId, label: "Ali" },
      { opens: "purchase", id: purchase.id, label: "B-3 · Mills" },
      { opens: "expenses", id: null, label: null },
      null,
    ]);
  });

  it("an undone payment points back to what it undid", async () => {
    const entry = await pay(300, at(1));
    await deletePartyPayment(db, { businessId }, entry.id, { reason: "mistake" });
    const s = await getAccountStatement(db, { businessId, accountId: bankId, dateStart: start, dateEnd: Date.now() + 1 });
    expect(s.rows.map((r) => [r.amountDelta, r.reversal, r.source?.label])).toEqual([
      [30000, false, "Ali"],
      [-30000, true, "Ali"],
    ]);
    expect(s.closingBalance).toBe(0);
  });

  it("another shop's account shows nothing", async () => {
    await pay(300, at(1));
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    const s = await getAccountStatement(db, { businessId: other, accountId: bankId, dateStart: start, dateEnd: end });
    expect(s).toEqual({ openingBalance: 0, rows: [], closingBalance: 0, totalIn: 0, totalOut: 0 });
  });
});
