import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts, branches, users } from "@business-suite/db/schema";
import { updateBooksSettings } from "../books/month-lock";
import { countDeletedByStaff } from "../alerts/alerts";
import { getVoidsAndReturns } from "../books/more-reports";
import { createTestDb } from "../test-utils/create-test-db";
import { getAccountBalance } from "../accounts/get-account-balance";
import { createExpense, voidExpense, listExpenses, listExpenseCategories, DEFAULT_EXPENSE_CATEGORIES } from "./expenses";
import { insertRow } from "../lib/db";

describe("expenses (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  const now = Date.now();
  const DAY = 86_400_000;
  const range = { dateStart: now - 60_000, dateEnd: now + 60_000 };
  const range2 = { start: now - 60_000, end: Date.now() + 60_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
  });
  const spend = (amount: number, category: string) =>
    createExpense(db, { businessId }, { amount, category, accountId: cashId, date: now });

  it("takes the money out of the account and totals by category", async () => {
    await spend(500, "Tea & refreshments");
    await spend(1500, "Electricity & gas");
    await spend(250, "Tea & refreshments");
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(-225000);
    const list = await listExpenses(db, { businessId, ...range });
    expect(list.total).toBe(225000);
    expect(list.byCategory).toEqual([
      { category: "Electricity & gas", total: 150000 },
      { category: "Tea & refreshments", total: 75000 },
    ]);
  });

  it("deleting gives the money back, hides it from the list and keeps who and why", async () => {
    const sana = (await insertRow(db, users, { businessId, name: "Sana", role: "admin", pinHash: "x" }))!.id;
    const e = await spend(500, "Repairs");
    await spend(100, "Rent");
    await expect(voidExpense(db, { businessId }, e.id, {} as never)).rejects.toThrow(/Pick why/);
    await expect(voidExpense(db, { businessId }, e.id, { reason: "other" })).rejects.toThrow(/Write why/);
    await voidExpense(db, { businessId, userId: sana }, e.id, { reason: "duplicate", note: "typed twice" });
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(-10000);

    const list = await listExpenses(db, { businessId, ...range });
    expect(list.rows.map((r) => r.category)).toEqual(["Rent"]);
    expect([list.total, list.byCategory]).toEqual([10000, [{ category: "Rent", total: 10000 }]]);
    const gone = await listExpenses(db, { businessId, ...range, deleted: true });
    expect(gone.rows.map((r) => [r.category, r.deleted])).toEqual([
      ["Repairs", { byName: "Sana", reason: "duplicate", note: "typed twice", remadeAsId: null }],
    ]);
    await expect(voidExpense(db, { businessId }, e.id, { reason: "mistake" })).rejects.toThrow("already deleted");

    // The owner hears about it (not Sana herself), and the owner's report lists it with why.
    expect([await countDeletedByStaff(db, businessId, null, now), await countDeletedByStaff(db, businessId, sana, now)]).toEqual([
      1, 0,
    ]);
    expect(await getVoidsAndReturns(db, businessId, range2)).toEqual([
      expect.objectContaining({
        kind: "expense",
        detail: "Repairs",
        amount: 50000,
        byName: "Sana",
        why: { reason: "duplicate", note: "typed twice" },
      }),
    ]);
  });

  it("Bring back makes a new expense linked to the deleted one, only once", async () => {
    const e = await spend(500, "Repairs");
    const live = await spend(100, "Rent");
    const again = { amount: 500, category: "Repairs", accountId: cashId, date: now };
    await expect(createExpense(db, { businessId }, { ...again, remadeFromId: live.id })).rejects.toThrow(/wasn't found/);
    await voidExpense(db, { businessId }, e.id, { reason: "mistake" });
    const made = await createExpense(db, { businessId }, { ...again, remadeFromId: e.id });
    const gone = await listExpenses(db, { businessId, ...range, deleted: true });
    expect(gone.rows[0]!.deleted!.remadeAsId).toBe(made.id);
    await expect(createExpense(db, { businessId }, { ...again, remadeFromId: e.id })).rejects.toThrow(/already made again/);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(-60000);
  });

  it("refuses to delete an expense in a closed month or from another branch's till", async () => {
    const old = await createExpense(db, { businessId }, { amount: 50, category: "Rent", accountId: cashId, date: now - 5 * DAY });
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now - 2 * DAY });
    await expect(voidExpense(db, { businessId }, old.id, { reason: "mistake" })).rejects.toThrow(
      /closed up to .*, so this expense can't be deleted/,
    );
    const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" }))!.id;
    const karachi = (await insertRow(db, branches, { businessId, name: "Karachi" }))!.id;
    const there = await createExpense(
      db,
      { businessId, branchId: lahore },
      { amount: 50, category: "Rent", accountId: cashId, date: now },
    );
    await expect(voidExpense(db, { businessId, branchId: karachi }, there.id, { reason: "mistake" })).rejects.toThrow(
      "This expense was made at Lahore. Delete it at a Lahore till.",
    );
    await voidExpense(db, { businessId, branchId: lahore }, there.id, { reason: "mistake" });
  });

  it("refuses another business's account or expense", async () => {
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(
      createExpense(db, { businessId: other }, { amount: 10, category: "Rent", accountId: cashId, date: now }),
    ).rejects.toThrow("account doesn't exist");
    const e = await spend(10, "Rent");
    await expect(voidExpense(db, { businessId: other }, e.id, { reason: "mistake" })).rejects.toThrow("not found");
  });

  it("suggests the shop's own categories first, then the defaults", async () => {
    await spend(10, "Generator fuel");
    await spend(10, "Generator fuel");
    await spend(10, "Rent");
    const cats = await listExpenseCategories(db, businessId);
    expect(cats.slice(0, 2)).toEqual(["Generator fuel", "Rent"]);
    expect(cats).toHaveLength(1 + DEFAULT_EXPENSE_CATEGORIES.length);
  });
});
