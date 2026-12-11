import { describe, it, expect, beforeEach } from "vitest";
import { asc, eq } from "drizzle-orm";
import { businesses, accounts, accountLedger, ledgerEvents, parties, journalLines, ledgerAccounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { ledgerAccountFor } from "./chart";
import { postJournal } from "./post-journal";
import { getTrialBalance } from "./trial-balance";

describe("the books engine (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  const date = Date.UTC(2026, 11, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
  });

  const linesOf = (entryId: string) => db.select().from(journalLines).where(eq(journalLines.entryId, entryId)).orderBy(asc(journalLines.position));

  it("refuses an entry that doesn't balance, and saves nothing", async () => {
    await expect(
      postJournal(db, {
        businessId,
        date,
        refType: "sale",
        lines: [
          { account: "receivable", amount: 1000 },
          { account: "sales", amount: -900 },
        ],
      }),
    ).rejects.toThrow("The books don't balance for this sale (off by Rs 1.00). Nothing was saved.");
    expect(await db.select().from(journalLines)).toEqual([]);
  });

  it("posts each ledger row once, as a line linked to it, dated with the document's date", async () => {
    const customer = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    const supplier = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" })).id;
    await insertRow(db, accountLedger, { businessId, accountId: cashId, amountDelta: 5000, reason: "x", refType: "doc", refId: "d1" });
    await insertRow(db, ledgerEvents, { businessId, partyId: customer, amountDelta: 3000, refType: "doc", refId: "d1" });
    await insertRow(db, ledgerEvents, { businessId, partyId: supplier, amountDelta: -2000, refType: "doc", refId: "d1" });
    const post = () =>
      postJournal(db, {
        businessId,
        date,
        refType: "doc",
        refId: "d1",
        fromLedgers: [{ refType: "doc", refIds: ["d1"] }],
        lines: [{ account: "sales", amount: -6000 }],
      });

    const entry = (await post())!;
    const lines = await linesOf(entry.id);
    expect(lines.map((l) => [l.amount, l.partyId, l.date, l.sourceRowId != null]).sort((x, y) => Number(y[0]) - Number(x[0]))).toEqual([
      [5000, null, date, true],
      [3000, customer, date, true],
      [-2000, supplier, date, true],
      [-6000, null, date, false],
    ]);
    const names = Object.fromEntries((await getTrialBalance(db, businessId)).map((r) => [r.name, r.balance]));
    expect(names).toEqual({ "Cash In Hand": 5000, "Customers owe you": 3000, "You owe suppliers": -2000, Sales: -6000 });

    // Posting again finds no new rows: only the extra line is left, which doesn't balance alone.
    await expect(post()).rejects.toThrow("don't balance");
    // A later row for the same document posts on its own.
    await insertRow(db, accountLedger, { businessId, accountId: cashId, amountDelta: 3000, reason: "x", refType: "doc", refId: "d1" });
    await insertRow(db, ledgerEvents, { businessId, partyId: customer, amountDelta: -3000, refType: "doc", refId: "d1" });
    const later = (await postJournal(db, { businessId, date, refType: "doc", refId: "d1", fromLedgers: [{ refType: "doc", refIds: ["d1"] }] }))!;
    expect((await linesOf(later.id)).map((l) => l.amount)).toEqual([3000, -3000]);
  });

  it("nothing to post: no entry", async () => {
    expect(await postJournal(db, { businessId, date, refType: "doc", lines: [{ account: "sales", amount: 0 }] })).toBeNull();
  });

  it("system, cash/bank and expense accounts are created once, with the same id on every till", async () => {
    const a = await ledgerAccountFor(db, businessId, "sales");
    expect(await ledgerAccountFor(db, businessId, "sales")).toBe(a);
    const rent = await ledgerAccountFor(db, businessId, { expenseCategory: "Rent" });
    expect(await ledgerAccountFor(db, businessId, { expenseCategory: " rent " })).toBe(rent);
    await ledgerAccountFor(db, businessId, { cashBankAccountId: cashId });
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "general_store" })).id;
    expect(await ledgerAccountFor(db, other, "sales")).not.toBe(a);
    const rows = await db.select().from(ledgerAccounts).where(eq(ledgerAccounts.businessId, businessId)).orderBy(asc(ledgerAccounts.name));
    expect(rows.map((r) => [r.name, r.type, r.role, r.accountId])).toEqual([
      ["Cash In Hand", "asset", "cash_bank", cashId],
      ["Rent", "expense", "expense", null],
      ["Sales", "income", "sales", null],
    ]);
    await expect(ledgerAccountFor(db, other, { cashBankAccountId: cashId })).rejects.toThrow("Cash or bank account not found.");
  });
});
