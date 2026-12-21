import { and, asc, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { expenses, accounts, accountLedger, parties, type DbClient, type Expense } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createExpenseSchema, type CreateExpenseInput } from "../validation/expense.schema";
import { postJournal, reverseJournal } from "../books/post-journal";
import { withTransaction, insertRow, updateRow } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { openAccount } from "../lib/owned";
import type { DeleteReasonInput } from "../validation/delete.schema";
import {
  deletedInfoFor,
  deletedInfoOf,
  markRemade,
  recordDeletion,
  refuseIfClosed,
  refuseOtherBranch,
  type DeleteContext,
  type DeletedInfo,
} from "../deletions/deletions";

/** Offered before the shop has used any of its own (plans/research/expenses.md). */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity & gas",
  "Salaries",
  "Transport",
  "Tea & refreshments",
  "Repairs",
  "Shop supplies",
  "Mobile & internet",
] as const;

/** Records money already paid out of an account, in one transaction (expense + ledger row). */
export async function createExpense(
  db: DbClient,
  ctx: { businessId: string; branchId?: string; createdBy?: string },
  rawInput: CreateExpenseInput,
): Promise<Expense> {
  const input = createExpenseSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    await openAccount(tx, ctx.businessId, input.accountId, ctx.branchId);
    if (input.partyId) {
      const party = (
        await tx
          .select({ id: parties.id })
          .from(parties)
          .where(and(eq(parties.id, input.partyId), eq(parties.businessId, ctx.businessId)))
      )[0];
      if (!party) throw new Error("That person or supplier doesn't exist.");
    }
    const amount = toPaisa(input.amount);
    const expense = await insertRow(tx, expenses, {
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      category: input.category,
      amount,
      partyId: input.partyId ?? null,
      accountId: input.accountId,
      note: input.note || null,
      date: input.date,
      createdBy: ctx.createdBy,
    });
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "expense", input.remadeFromId, expense.id);
    await tx.insert(accountLedger).values({
      businessId: ctx.businessId,
      accountId: input.accountId,
      amountDelta: -amount,
      reason: `Expense: ${input.category}`,
      refType: "expense",
      refId: expense.id,
      createdAt: expense.date,
    });
    // The books: each category is its own expense account.
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: expense.date,
      refType: "expense",
      refId: expense.id,
      createdBy: ctx.createdBy,
      fromLedgers: [{ refType: "expense", refIds: [expense.id] }],
      lines: [{ account: { expenseCategory: expense.category }, amount }],
    });
    return expense;
  });
}

/**
 * Deletes a wrong expense (plans/research/bills.md "Deleted bills"): a reversal row gives the money
 * back to the account and the books are mirrored; the expense stays, with who deleted it and why.
 */
export async function voidExpense(db: DbClient, ctx: DeleteContext, expenseId: string, why: DeleteReasonInput): Promise<Expense> {
  return withTransaction(db, async (tx) => {
    const expense = (
      await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.businessId, ctx.businessId)))
    )[0];
    if (!expense) throw new Error("Expense not found.");
    await refuseOtherBranch(tx, ctx, expense.branchId, "This expense");
    if (expense.voidedAt) throw new Error("This expense is already deleted.");
    await refuseIfClosed(tx, ctx.businessId, expense.date, "this expense");
    const original = await tx
      .select()
      .from(accountLedger)
      .where(and(eq(accountLedger.refType, "expense"), eq(accountLedger.refId, expenseId)));
    for (const row of original) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: row.accountId,
        amountDelta: -row.amountDelta,
        reason: "Expense deleted",
        ...reversalOf(ctx.businessId, row.id),
      });
    }
    const voidedAt = Date.now();
    await reverseJournal(tx, { businessId: ctx.businessId, date: "original", refTypes: ["expense"], refId: expenseId });
    await recordDeletion(tx, ctx, "expense", expenseId, why);
    return await updateRow(tx, expenses, expenseId, { voidedAt });
  });
}

export interface ExpenseRow {
  id: string;
  date: number;
  category: string;
  amount: number;
  accountId: string | null;
  accountName: string | null;
  partyId: string | null;
  partyName: string | null;
  note: string | null;
  voidedAt: number | null;
  /** Set in the Deleted view: who deleted it and why. */
  deleted?: DeletedInfo;
}

export interface ExpenseList {
  rows: ExpenseRow[];
  /** Paisa (deleted expenses are never counted). */
  total: number;
  byCategory: { category: string; total: number }[];
}

/**
 * Expenses in a period (newest first), with the total and per-category totals. Deleted expenses
 * are left out; `deleted` lists only them, with who deleted each and why.
 */
export async function listExpenses(
  db: DbClient,
  /** branchId: only that branch's expenses (plans/research/branches.md, B4). */
  input: { businessId: string; dateStart: number; dateEnd: number; branchId?: string; deleted?: boolean },
): Promise<ExpenseList> {
  const inRange = and(
    eq(expenses.businessId, input.businessId),
    gte(expenses.date, input.dateStart),
    lt(expenses.date, input.dateEnd),
    input.branchId ? eq(expenses.branchId, input.branchId) : undefined,
  );
  const rows = await db
    .select({
      id: expenses.id,
      date: expenses.date,
      category: expenses.category,
      amount: expenses.amount,
      accountId: expenses.accountId,
      accountName: accounts.name,
      partyId: expenses.partyId,
      partyName: parties.name,
      note: expenses.note,
      voidedAt: expenses.voidedAt,
    })
    .from(expenses)
    .leftJoin(accounts, eq(accounts.id, expenses.accountId))
    .leftJoin(parties, eq(parties.id, expenses.partyId))
    .where(and(inRange, input.deleted ? isNotNull(expenses.voidedAt) : isNull(expenses.voidedAt)))
    .orderBy(desc(expenses.date), desc(expenses.createdAt));
  if (input.deleted) {
    const info = await deletedInfoFor(
      db,
      input.businessId,
      "expense",
      rows.map((r) => r.id),
    );
    return { rows: rows.map((r) => ({ ...r, deleted: deletedInfoOf(info, r.id) })), total: 0, byCategory: [] };
  }
  const byCategory = await db
    .select({ category: expenses.category, total: sql<number>`SUM(${expenses.amount})` })
    .from(expenses)
    .where(and(inRange, isNull(expenses.voidedAt)))
    .groupBy(expenses.category)
    .orderBy(desc(sql`SUM(${expenses.amount})`));
  return { rows, total: byCategory.reduce((s, c) => s + c.total, 0), byCategory };
}

/** Categories to suggest: the shop's own (most used first), then the defaults it hasn't used. */
export async function listExpenseCategories(db: DbClient, businessId: string): Promise<string[]> {
  const used = (
    await db
      .select({ category: expenses.category })
      .from(expenses)
      .where(eq(expenses.businessId, businessId))
      .groupBy(expenses.category)
      .orderBy(desc(sql`COUNT(*)`), asc(expenses.category))
  ).map((r) => r.category);
  return [...used, ...DEFAULT_EXPENSE_CATEGORIES.filter((c) => !used.includes(c))];
}
