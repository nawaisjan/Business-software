import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items, parties, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createAccount } from "./create-account";
import { transferMoney } from "./transfer-money";
import { recordMoney, voidMoneyEntry } from "./money-entries";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { createExpense } from "../expenses/expenses";
import { listMoneyBook } from "./money-book";
import type { ListMoneyBookInput } from "../validation/money-book.schema";

const DAY = 86_400_000;

describe("listMoneyBook (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  let bankId: string;
  let saleId: string;
  let ownerEntryId: string;
  const start = Date.now() - 3 * DAY;
  const end = Date.now() - DAY;
  const at = (n: number) => start + n * 60_000;

  // In the period, oldest first:
  // 1 sale paid into the bank (INV-9, Ali) · 2 its void · 3 Ali pays cash · 4 owner puts money in
  // 5 loan taken · 6 other income · 7 expense · 8 cash moved to the bank (two rows).
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await createAccount(db, { businessId }, { name: "Cash In Hand", type: "cash" })).id;
    bankId = (await createAccount(db, { businessId }, { name: "Meezan", type: "bank" })).id;
    const cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    const aliId = (await insertRow(db, parties, { businessId, name: "Ali Traders", type: "customer" }))!.id;

    saleId = (
      await createSale(
        db,
        { businessId, warehouseId, cashAccountId: cashId, invoiceNumber: "INV-9" },
        {
          partyId: aliId,
          date: at(1),
          channel: "invoice",
          items: [{ itemId: cupId, qty: 1, unitPrice: 200 }],
          payments: [{ accountId: bankId, amount: 200 }],
        },
      )
    ).id;
    await voidSale(db, { businessId }, saleId);
    await recordPartyPayment(
      db,
      { businessId },
      { partyId: aliId, accountId: cashId, direction: "in", amount: 300, date: at(3) },
    );
    ownerEntryId = (
      await recordMoney(db, { businessId }, { accountId: cashId, kind: "owner_in", amount: 400, note: "From home", date: at(4) })
    ).id;
    await recordMoney(db, { businessId }, { accountId: bankId, kind: "loan_taken", amount: 500, lender: "Brother", date: at(5) });
    await recordMoney(
      db,
      { businessId },
      { accountId: cashId, kind: "other_income", amount: 60, category: "Commission", date: at(6) },
    );
    await createExpense(db, { businessId }, { amount: 70, category: "Tea", accountId: cashId, date: at(7) });
    await transferMoney(db, { businessId }, { fromAccountId: cashId, toAccountId: bankId, amount: 100, date: at(8) });
  });

  // The void is recorded when it's done (today), so the period runs to now for most checks.
  const book = (over: Partial<ListMoneyBookInput> = {}) =>
    listMoneyBook(db, businessId, { start, end: Date.now() + DAY, ...over });
  const reasons = async (over: Partial<ListMoneyBookInput>) => (await book(over)).rows.map((r) => r.reason);

  it("lists every account's moves newest first, with the account, and totals over all pages", async () => {
    const all = await book();
    expect(all.rows).toHaveLength(9);
    expect(all.rows[0]).toMatchObject({ reason: "Sale voided", accountName: "Meezan", reversal: true, amountDelta: -20000 });
    expect(all.rows.at(-1)).toMatchObject({ reason: "Sale payment received", accountName: "Meezan", accountType: "bank" });
    expect(all).toMatchObject({
      more: false,
      totalIn: 20000 + 30000 + 40000 + 50000 + 6000 + 10000,
      totalOut: 20000 + 7000 + 10000,
    });

    // Pages of 4: nothing repeated or skipped; totals stay those of the whole list.
    const first = await book({ limit: 4 });
    const second = await book({ limit: 4, offset: 4 });
    const third = await book({ limit: 4, offset: 8 });
    expect([first.more, second.more, third.more]).toEqual([true, true, false]);
    expect([...first.rows, ...second.rows, ...third.rows].map((r) => r.id)).toEqual(all.rows.map((r) => r.id));
    expect(third.totalIn).toBe(all.totalIn);
  });

  it("filters by type (an undo counts as what it undid), by account and by period", async () => {
    expect(await reasons({ type: "sales" })).toEqual(["Sale voided", "Sale payment received"]);
    expect(await reasons({ type: "payments" })).toEqual(["Payment received from party"]);
    expect(await reasons({ type: "expenses" })).toEqual(["Expense: Tea"]);
    // Both halves of a transfer share a time: compare without order.
    expect((await reasons({ type: "moved" })).sort()).toEqual(["Moved from Cash In Hand", "Moved to Meezan"]);
    expect((await book({ type: "owner" })).rows.map((r) => r.moneyEntry?.kind)).toEqual(["owner_in"]);
    expect((await book({ type: "loans" })).rows.map((r) => r.moneyEntry?.kind)).toEqual(["loan_taken"]);
    expect((await book({ type: "other" })).rows.map((r) => r.moneyEntry?.kind)).toEqual(["other_income"]);
    // A starting balance is "other" too.
    await createAccount(db, { businessId }, { name: "HBL", type: "bank", openingBalance: 50 });
    expect((await book({ type: "other" })).rows.map((r) => r.refType).sort()).toEqual(["account", "money_entry"]);

    expect((await book({ accountId: bankId })).rows.map((r) => r.refType)).toEqual([
      "reversal",
      "transfer",
      "money_entry",
      "sale",
    ]);
    // Cash & Bank's tabs: only cash, or only banks and wallets; totals follow.
    const cash = await book({ accountTypes: ["cash"] });
    expect(new Set(cash.rows.map((r) => r.accountType))).toEqual(new Set(["cash"]));
    expect([cash.rows.length, cash.totalIn, cash.totalOut]).toEqual([5, 30000 + 40000 + 6000, 7000 + 10000]);
    const banks = await book({ accountTypes: ["bank", "wallet"] });
    expect([banks.rows.length, banks.totalIn, banks.totalOut]).toEqual([5, 20000 + 50000 + 10000 + 5000, 20000]);
    // Only the period: the void (today) is outside the window that ends yesterday.
    expect(await reasons({ type: "sales", end })).toEqual(["Sale payment received"]);
  });

  it("searches what it was, the bill number, the party and the note", async () => {
    expect(await reasons({ search: "inv-9" })).toEqual(["Sale voided", "Sale payment received"]);
    expect(await reasons({ search: "ali" })).toEqual(["Sale voided", "Payment received from party", "Sale payment received"]);
    expect(await reasons({ search: "tea" })).toEqual(["Expense: Tea"]);
    expect((await book({ search: "from home" })).rows.map((r) => r.note)).toEqual(["From home"]);
    expect((await book({ search: "commission" })).rows).toHaveLength(1);
    expect((await book({ search: "50%" })).rows).toHaveLength(0);
  });

  it("each account's change over the period, and a Money in / out row can be voided from here", async () => {
    const all = await book();
    expect(all.changeByAccount).toEqual({
      [cashId]: 30000 + 40000 + 6000 - 7000 - 10000,
      [bankId]: 20000 - 20000 + 50000 + 10000,
    });
    const owner = all.rows.find((r) => r.moneyEntry?.kind === "owner_in")!;
    expect(owner.moneyEntry).toEqual({ id: ownerEntryId, kind: "owner_in", voided: false });

    await voidMoneyEntry(db, { businessId }, ownerEntryId, { reason: "mistake" });
    const after = await book({ type: "owner" });
    expect(after.rows.map((r) => [r.reversal, r.moneyEntry?.voided])).toEqual([
      [true, true],
      [false, true],
    ]);
    // Another shop sees nothing.
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    expect((await listMoneyBook(db, other, { start: 0, end: Date.now() + DAY })).rows).toEqual([]);
  });
});
