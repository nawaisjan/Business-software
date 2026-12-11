import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, accounts, accountLedger } from "@business-suite/db/schema";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "../test-utils/create-test-db";
import { busyDay } from "../test-utils/busy-day";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { createExpense } from "../expenses/expenses";
import { recordMoney } from "../accounts/money-entries";
import { transferMoney } from "../accounts/transfer-money";
import { createParty } from "../ledger/create-party";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { getBalanceSheet, getBooksLines, getCashFlowStatement, getProfitAndLoss, MAX_COLUMNS } from "./statements";

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const endOf = (t: number) => t + 86400000 - 1;
const nov = { start: day(2026, 11, 1), end: endOf(day(2026, 11, 30)) };
const dec = { start: day(2026, 12, 1), end: endOf(day(2026, 12, 31)) };
const rows = (s: { rows: { name: string; amounts: number[] }[] }) => Object.fromEntries(s.rows.map((r) => [r.name, r.amounts]));

describe("the three main reports from the books (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  let soapId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    bankId = (await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" })).id;
    soapId = (await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 20 })).id;
  });

  /** Sells `qty` soaps for cash on `date`. */
  const sell = (qty: number, date: number) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: qty * 150, receivingAccountId: cashId },
      { partyId: null, date, channel: "pos", items: [{ itemId: soapId, qty, unitPrice: 150 }] },
    );

  it("money you made: sales, cost, gross profit, running costs, other income and profit, a column per month", async () => {
    await sell(4, day(2026, 11, 3)); // Rs 600, cost 400
    await sell(2, day(2026, 12, 2)); // Rs 300, cost 200
    const wrong = await sell(1, day(2026, 12, 2));
    await voidSale(db, { businessId }, wrong.id);
    await createExpense(db, { businessId }, { category: "Rent", amount: 50, accountId: cashId, date: day(2026, 11, 10) });
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "other_income", category: "Commission", amount: 30, date: day(2026, 12, 5) });

    const pl = await getProfitAndLoss(db, businessId, [nov, dec]);
    expect(pl.sales.totals).toEqual([60000, 30000]); // the voided sale nets to nothing
    expect(pl.cogs.totals).toEqual([40000, 20000]);
    expect(pl.grossProfit).toEqual([20000, 10000]);
    expect(rows(pl.costs)).toEqual({ Rent: [5000, 0] });
    expect(rows(pl.otherIncome)).toEqual({ Commission: [0, 3000] });
    expect(pl.profit).toEqual([15000, 13000]);
  });

  it("what you own and owe balances on every date; this year's profit and earlier years' add up to all profit", async () => {
    await sell(4, day(2026, 6, 20)); // last financial year (July–June)
    await sell(2, day(2026, 8, 1));
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "loan_taken", lender: "Uncle", amount: 1000, date: day(2026, 8, 2) });
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "owner_out", amount: 100, date: day(2026, 8, 3) });
    const yearStart = day(2026, 7, 1);
    const sheet = await getBalanceSheet(db, businessId, [
      { asOf: endOf(day(2026, 6, 30)), yearStart: day(2025, 7, 1) },
      { asOf: Date.now() + 1, yearStart },
    ]);
    expect(sheet.difference).toEqual([0, 0]);
    const owner = rows(sheet.owner);
    expect(owner["Profit from earlier years"]).toEqual([0, 20000]); // June's sale belongs to last year by August
    expect(owner["Profit this year"]).toEqual([20000, 10000]);
    expect(owner["Owner's money out"]).toEqual([0, -10000]);
    expect(rows(sheet.owe)).toEqual({ "Loan from Uncle": [0, 100000] });
    expect(rows(sheet.own)["Cash In Hand"]).toEqual([60000, 60000 + 30000 + 100000 - 10000]);
  });

  it("a busy day of every kind of event: the balance sheet balances", async () => {
    const { db: busy, businessId: id } = await busyDay();
    const sheet = await getBalanceSheet(busy, id, [{ asOf: Date.now() + 1, yearStart: day(2026, 7, 1) }]);
    expect(sheet.difference).toEqual([0]);
    expect(sheet.own.totals[0]).toBeGreaterThan(0);
  });

  it("where cash came from and went: start + every category = end, equal to the cash ledgers; moving money between accounts isn't a flow", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1000 });
    await sell(2, day(2026, 11, 3));
    await recordPartyPayment(db, { businessId }, { partyId: ali.id, accountId: bankId, direction: "in", amount: 400, date: day(2026, 11, 4) });
    await createExpense(db, { businessId }, { category: "Rent", amount: 50, accountId: cashId, date: day(2026, 11, 5) });
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "owner_in", amount: 1000, date: day(2026, 11, 6) });
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "loan_taken", lender: "Uncle", amount: 500, date: day(2026, 11, 6) });
    await transferMoney(db, { businessId }, { fromAccountId: cashId, toAccountId: bankId, amount: 200, date: day(2026, 11, 7) });

    const flow = await getCashFlowStatement(db, businessId, [nov]);
    expect(flow.opening).toEqual([0]);
    expect(Object.fromEntries(flow.categories.map((c) => [c.key, c.amounts[0]]))).toEqual({
      customers: 30000 + 40000,
      costs: -5000,
      owner: 100000,
      loans: 50000,
    });
    const [cashInLedgers] = await db
      .select({ total: sql<number>`SUM(${accountLedger.amountDelta})` })
      .from(accountLedger)
      .where(eq(accountLedger.businessId, businessId));
    expect(flow.closing).toEqual([Number(cashInLedgers!.total)]);
    expect(flow.closing[0]).toBe(flow.opening[0]! + flow.categories.reduce((s, c) => s + c.amounts[0]!, 0));
  });

  it("a busy day: cash at the end equals the start plus every category", async () => {
    const { db: busy, businessId: id } = await busyDay();
    const all = { start: 0, end: Date.now() + 1 };
    const flow = await getCashFlowStatement(busy, id, [all]);
    expect(flow.closing[0]).toBe(flow.opening[0]! + flow.categories.reduce((s, c) => s + c.amounts[0]!, 0));
    expect(flow.categories.map((c) => c.key)).not.toContain("other");
  });

  it("tap a figure: its lines add up to it and carry the bill number and party", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    const sale = await createSale(
      db,
      { businessId, warehouseId },
      { partyId: ali.id, date: day(2026, 11, 3), channel: "invoice", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] },
    );
    await sell(1, day(2026, 11, 4));
    const pl = await getProfitAndLoss(db, businessId, [nov]);
    const salesRow = pl.sales.rows[0]!;
    const behind = await getBooksLines(db, businessId, { ledgerAccountIds: [salesRow.ledgerAccountId!], start: nov.start, end: nov.end });
    expect(-behind.lines.reduce((s, l) => s + l.amount, 0)).toBe(salesRow.amounts[0]);
    expect(behind.lines.find((l) => l.refId === sale.id)).toMatchObject({ refType: "sale", number: sale.invoiceNumber, partyName: "Ali" });
    expect(behind.more).toBe(false);

    const flow = await getCashFlowStatement(db, businessId, [nov]);
    const cashBehind = await getBooksLines(db, businessId, { cashCategory: "customers", start: nov.start, end: nov.end });
    expect(cashBehind.lines.reduce((s, l) => s + l.amount, 0)).toBe(flow.categories.find((c) => c.key === "customers")!.amounts[0]);
  });

  it("refuses no columns or more than the limit", async () => {
    await expect(getProfitAndLoss(db, businessId, [])).rejects.toThrow(/between 1 and/);
    await expect(
      getProfitAndLoss(
        db,
        businessId,
        Array.from({ length: MAX_COLUMNS + 1 }, () => nov),
      ),
    ).rejects.toThrow(/between 1 and/);
    await expect(getProfitAndLoss(db, businessId, [{ start: nov.end, end: nov.start }])).rejects.toThrow(/isn't valid/);
    await expect(getCashFlowStatement(db, businessId, [{ start: "x", end: 1 } as never])).rejects.toThrow(/isn't valid/);
    await expect(getBalanceSheet(db, businessId, [{ asOf: 1, yearStart: 5 }])).rejects.toThrow(/isn't valid/);
    await expect(getBooksLines(db, businessId, { cashCategory: "nope" as never, start: 0, end: 1 })).rejects.toThrow(/can't be opened/);
  });
});
