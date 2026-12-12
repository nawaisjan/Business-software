import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, accounts, accountLedger, branches, moneyEntries, users } from "@business-suite/db/schema";
import { updateBooksSettings } from "../books/month-lock";
import { createTestDb } from "../test-utils/create-test-db";
import { booked, forgetBooks } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { getAccountBalance } from "./get-account-balance";
import { listDeletedMoneyEntries, listIncomeCategories, listLoans, recordMoney, voidMoneyEntry } from "./money-entries";
import { postHistoryToBooks } from "../books/post-history";
import { getTrialBalance } from "../books/trial-balance";

describe("money in and out by hand (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  const date = Date.UTC(2026, 10, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
  });

  const money = (input: Omit<Parameters<typeof recordMoney>[2], "accountId" | "date">) =>
    recordMoney(db, { businessId }, { accountId: cashId, date, ...input });
  const balance = () => getAccountBalance(db, { businessId, accountId: cashId });

  it("each kind moves the cash and lands on its own account in the books", async () => {
    const cases = [
      [
        { kind: "owner_in", amount: 1000 },
        { "Cash In Hand": 100000, "Owner's money in": -100000 },
      ],
      [
        { kind: "owner_out", amount: 200 },
        { "Cash In Hand": -20000, "Owner's money out": 20000 },
      ],
      [
        { kind: "other_income", category: "Commission", amount: 150 },
        { "Cash In Hand": 15000, Commission: -15000 },
      ],
      [
        { kind: "other_income", category: "Other", amount: 10 },
        { "Cash In Hand": 1000, "Other income": -1000 },
      ],
      [
        { kind: "correction_in", amount: 5 },
        { "Cash In Hand": 500, "Cash over or short": -500 },
      ],
      [
        { kind: "correction_out", amount: 3 },
        { "Cash In Hand": -300, "Cash over or short": 300 },
      ],
    ] as const;
    for (const [input, books] of cases) {
      const entry = await money(input);
      expect(await booked(db, "money_entry", entry.id)).toEqual({ byAccount: books, dates: [date] });
    }
    expect(await balance()).toBe(100000 - 20000 + 15000 + 1000 + 500 - 300);
    const reasons = (await db.select().from(accountLedger).where(eq(accountLedger.refType, "money_entry"))).map((r) => r.reason);
    expect(reasons.sort()).toEqual([
      "Cash found (correction)",
      "Cash missing (correction)",
      "Other income: Commission",
      "Other income: Other",
      "Owner put money in",
      "Owner took money out",
    ]);
  });

  it("a loan: taken from a new lender, repaid with interest as a cost; what's owed comes from the books", async () => {
    const taken = await money({ kind: "loan_taken", lender: "Bank Alfalah", amount: 10000, note: "for Eid stock" });
    expect((await booked(db, "money_entry", taken.id)).byAccount).toEqual({
      "Cash In Hand": 1000000,
      "Loan from Bank Alfalah": -1000000,
    });
    const loanId = taken.loanId!;
    await money({ kind: "loan_taken", loanId, amount: 2000 }); // more from the same lender
    const repaid = await money({ kind: "loan_repaid", loanId, amount: 3500, interest: 500 });
    expect((await booked(db, "money_entry", repaid.id)).byAccount).toEqual({
      "Cash In Hand": -350000,
      "Loan from Bank Alfalah": 300000,
      "Loan interest": 50000,
    });
    expect(await listLoans(db, businessId)).toMatchObject([{ id: loanId, lender: "Bank Alfalah", owed: 900000 }]);

    // Repaying more than is owed is refused, and nothing is saved.
    await expect(money({ kind: "loan_repaid", loanId, amount: 9001 })).rejects.toThrow(
      /Only Rs 9,000\.00 is still owed to Bank Alfalah/,
    );
    expect(await db.select().from(moneyEntries)).toHaveLength(3);
    // The rest of it, with interest on top, clears the loan.
    await money({ kind: "loan_repaid", loanId, amount: 9100, interest: 100 });
    expect((await listLoans(db, businessId))[0]!.owed).toBe(0);
  });

  it("refuses bad input: missing lender, loan, category; interest on the wrong kind or above the amount", async () => {
    await expect(money({ kind: "loan_taken", amount: 100 })).rejects.toThrow(/Who lent the money/);
    await expect(money({ kind: "loan_repaid", amount: 100 })).rejects.toThrow(/Choose the loan/);
    await expect(money({ kind: "other_income", amount: 100 })).rejects.toThrow(/what it was for/);
    await expect(money({ kind: "owner_in", amount: 100, interest: 5 })).rejects.toThrow(/Only a loan repayment has interest/);
    const { loanId } = await money({ kind: "loan_taken", lender: "Uncle", amount: 100 });
    await expect(money({ kind: "loan_repaid", loanId: loanId!, amount: 10, interest: 20 })).rejects.toThrow(
      /Interest can't be more/,
    );
    await expect(money({ kind: "owner_in", amount: 0 })).rejects.toThrow(/more than 0/);
    await expect(recordMoney(db, { businessId }, { accountId: "nope", kind: "owner_in", amount: 5, date })).rejects.toThrow(
      /account doesn't exist/,
    );
    expect(await db.select().from(moneyEntries)).toHaveLength(1);
  });

  it("voiding puts the money back and mirrors the books; it can't be voided twice", async () => {
    const entry = await money({ kind: "owner_out", amount: 400 });
    await voidMoneyEntry(db, { businessId }, entry.id, { reason: "mistake" });
    expect(await balance()).toBe(0);
    expect((await booked(db, "reversal", entry.id)).byAccount).toEqual({ "Cash In Hand": 40000, "Owner's money out": -40000 });
    await expect(voidMoneyEntry(db, { businessId }, entry.id, { reason: "mistake" })).rejects.toThrow(/already deleted/);
    expect(await db.select().from(moneyEntries)).toMatchObject([{ id: entry.id, voidedAt: expect.any(Number) }]);
  });

  it("a loan that was partly repaid can't be voided until the repayments are", async () => {
    const taken = await money({ kind: "loan_taken", lender: "Uncle", amount: 1000 });
    const repaid = await money({ kind: "loan_repaid", loanId: taken.loanId!, amount: 200 });
    await expect(voidMoneyEntry(db, { businessId }, taken.id, { reason: "mistake" })).rejects.toThrow(
      /Delete the payments first/,
    );
    await voidMoneyEntry(db, { businessId }, repaid.id, { reason: "mistake" });
    await voidMoneyEntry(db, { businessId }, taken.id, { reason: "mistake" });
    expect((await listLoans(db, businessId))[0]!.owed).toBe(0);
  });

  it("Deleted entries: who deleted each and why; Bring back makes a new entry once", async () => {
    const sana = (await insertRow(db, users, { businessId, name: "Sana", role: "admin", pinHash: "x" }))!.id;
    const taken = await money({ kind: "loan_taken", lender: "Uncle", amount: 1000 });
    await money({ kind: "owner_in", amount: 50 });
    await voidMoneyEntry(db, { businessId, userId: sana }, taken.id, { reason: "test" });
    const range = { businessId, dateStart: date - 1, dateEnd: date + 1 };
    const [gone, ...rest] = await listDeletedMoneyEntries(db, range);
    expect(rest).toEqual([]);
    expect(gone).toMatchObject({
      id: taken.id,
      kind: "loan_taken",
      amount: 100000,
      lender: "Uncle",
      accountName: "Cash In Hand",
    });
    expect(gone!.deleted).toEqual({ byName: "Sana", reason: "test", note: null, remadeAsId: null });

    const again = await money({ kind: "loan_taken", loanId: taken.loanId!, amount: 1000, remadeFromId: taken.id });
    expect((await listDeletedMoneyEntries(db, range))[0]!.deleted.remadeAsId).toBe(again.id);
    await expect(money({ kind: "loan_taken", loanId: taken.loanId!, amount: 1000, remadeFromId: taken.id })).rejects.toThrow(
      /already made again/,
    );
    expect(await balance()).toBe(105000);
  });

  it("refuses to delete an entry in a closed month or from another branch's till", async () => {
    const old = await money({ kind: "owner_in", amount: 10 });
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: date + 1 });
    await expect(voidMoneyEntry(db, { businessId }, old.id, { reason: "mistake" })).rejects.toThrow(
      /so this entry can't be deleted/,
    );
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: null, reason: "test" });
    const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" }))!.id;
    const there = await recordMoney(
      db,
      { businessId, branchId: lahore },
      { accountId: cashId, kind: "owner_in", amount: 5, date },
    );
    await expect(voidMoneyEntry(db, { businessId, branchId: "elsewhere" }, there.id, { reason: "mistake" })).rejects.toThrow(
      "This entry was made at Lahore. Delete it at a Lahore till.",
    );
  });

  it("income categories: the shop's own, most used first, then the defaults", async () => {
    expect(await listIncomeCategories(db, businessId)).toEqual(["Commission", "Rent received", "Scrap sale", "Other"]);
    await money({ kind: "other_income", category: "Scrap sale", amount: 5 });
    await money({ kind: "other_income", category: "Scrap sale", amount: 5 });
    await money({ kind: "other_income", category: "Parking", amount: 5 });
    expect(await listIncomeCategories(db, businessId)).toEqual(["Scrap sale", "Parking", "Commission", "Rent received", "Other"]);
  });

  it("history gives the same books as posting live, voids included", async () => {
    const taken = await money({ kind: "loan_taken", lender: "Uncle", amount: 1000 });
    await money({ kind: "loan_repaid", loanId: taken.loanId!, amount: 300, interest: 100 });
    const wrong = await money({ kind: "other_income", category: "Commission", amount: 50 });
    await voidMoneyEntry(db, { businessId }, wrong.id, { reason: "mistake" });
    const before = await getTrialBalance(db, businessId);
    await forgetBooks(db);
    expect((await postHistoryToBooks(db, businessId)).leftover).toEqual([]);
    expect(await getTrialBalance(db, businessId)).toEqual(before);
  });
});
