import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getAccountBalance } from "../accounts/get-account-balance";
import { createExpense, voidExpense, listExpenses, listExpenseCategories, DEFAULT_EXPENSE_CATEGORIES } from "./expenses";
import { insertRow } from "../lib/db";

describe("expenses (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  const now = Date.now();
  const range = { dateStart: now - 60_000, dateEnd: now + 60_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
  });
  const spend = (amount: number, category: string) => createExpense(db, { businessId }, { amount, category, accountId: cashId, date: now });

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

  it("voiding gives the money back, keeps the record, and can't happen twice", async () => {
    const e = await spend(500, "Repairs");
    await voidExpense(db, businessId, e.id);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(0);
    const list = await listExpenses(db, { businessId, ...range });
    expect(list.rows[0]!.voidedAt).not.toBeNull();
    expect(list.total).toBe(0);
    await expect(voidExpense(db, businessId, e.id)).rejects.toThrow("already voided");
  });

  it("refuses another business's account or expense", async () => {
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(createExpense(db, { businessId: other }, { amount: 10, category: "Rent", accountId: cashId, date: now })).rejects.toThrow(
      "account doesn't exist",
    );
    const e = await spend(10, "Rent");
    await expect(voidExpense(db, other, e.id)).rejects.toThrow("not found");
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
