import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import {
  accounts,
  accountLedger as accountLedgerRows,
  journalLines,
  loans,
  moneyEntries,
  type DbClient,
  type Loan,
  type MoneyEntry,
} from "@business-suite/db";
import { formatMoney, MONEY_IN_KINDS, toPaisa, type MoneyEntryKind } from "@business-suite/types";
import { insertRow, updateRow, withTransaction } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { recordAccountChange } from "./record-account-change";
import { ledgerAccountIdFor, type LedgerAccountTarget } from "../books/chart";
import { postJournal, reverseJournal, type JournalLineInput } from "../books/post-journal";
import { recordMoneySchema, type RecordMoneyInput } from "../validation/money.schema";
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

export const DEFAULT_INCOME_CATEGORIES = ["Commission", "Rent received", "Scrap sale", "Other"];

/** Where the other side of each kind goes in the books. */
const OTHER_SIDE: Record<Exclude<MoneyEntryKind, "loan_taken" | "loan_repaid" | "other_income">, LedgerAccountTarget> = {
  owner_in: "owner_capital",
  owner_out: "drawings",
  correction_in: "cash_over_short",
  correction_out: "cash_over_short",
};

export interface LoanWithBalance extends Loan {
  /** Paisa still owed to the lender. */
  owed: number;
}

/**
 * Money moved by hand on Cash & Bank (plans/research/accounting.md, step 4): the account row and
 * its entry in the books, in one transaction. A new lender's loan is created on the way.
 */
export async function recordMoney(
  db: DbClient,
  ctx: { businessId: string; branchId?: string; createdBy?: string },
  rawInput: RecordMoneyInput,
): Promise<MoneyEntry> {
  const input = recordMoneySchema.parse(rawInput);
  const amount = toPaisa(input.amount);
  const interest = toPaisa(input.interest ?? 0);
  return withTransaction(db, async (tx) => {
    await openAccount(tx, ctx.businessId, input.accountId, ctx.branchId);

    let loan: Loan | undefined;
    if (input.loanId) {
      [loan] = await tx
        .select()
        .from(loans)
        .where(and(eq(loans.id, input.loanId), eq(loans.businessId, ctx.businessId)));
      if (!loan) throw new Error("Loan not found.");
    } else if (input.kind === "loan_taken") {
      loan = await insertRow(tx, loans, { businessId: ctx.businessId, lender: input.lender! });
    }
    if (input.kind === "loan_repaid") {
      const owed = await loanOwed(tx, ctx.businessId, loan!.id);
      if (amount - interest > owed) {
        throw new Error(
          `Only ${formatMoney(owed)} is still owed to ${loan!.lender}. Put the rest down as interest, or lower the amount.`,
        );
      }
    }

    const entry = await insertRow(tx, moneyEntries, {
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      accountId: input.accountId,
      kind: input.kind,
      amount,
      interest,
      loanId: loan?.id ?? null,
      category: input.kind === "other_income" ? input.category! : null,
      note: input.note || null,
      date: input.date,
      createdBy: ctx.createdBy,
    });
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "money_entry", input.remadeFromId, entry.id);
    const moneyIn = MONEY_IN_KINDS.includes(input.kind);
    const row = await recordAccountChange(tx, {
      businessId: ctx.businessId,
      accountId: input.accountId,
      amountDelta: moneyIn ? amount : -amount,
      reason: moneyReason(entry, loan?.lender) + (entry.note ? ` (${entry.note})` : ""),
      refType: "money_entry",
      refId: entry.id,
      createdAt: input.date,
    });

    await postJournal(tx, {
      businessId: ctx.businessId,
      date: input.date,
      refType: "money_entry",
      refId: entry.id,
      createdBy: ctx.createdBy,
      fromLedgers: [{ rowIds: [row.id] }],
      lines: moneyEntryLines(entry),
    });
    return entry;
  });
}

/**
 * Deletes a wrong entry (plans/research/bills.md "Deleted bills"): the money goes back to the
 * account and the books are mirrored; the entry stays, with who deleted it and why.
 */
export async function voidMoneyEntry(
  db: DbClient,
  ctx: DeleteContext,
  entryId: string,
  why: DeleteReasonInput,
): Promise<MoneyEntry> {
  const { businessId } = ctx;
  return withTransaction(db, async (tx) => {
    const [entry] = await tx
      .select()
      .from(moneyEntries)
      .where(and(eq(moneyEntries.id, entryId), eq(moneyEntries.businessId, businessId)));
    if (!entry) throw new Error("Entry not found.");
    await refuseOtherBranch(tx, ctx, entry.branchId, "This entry");
    if (entry.voidedAt) throw new Error("This entry is already deleted.");
    await refuseIfClosed(tx, businessId, entry.date, "this entry");
    if (entry.kind === "loan_taken" && (await loanOwed(tx, businessId, entry.loanId!)) < entry.amount) {
      throw new Error("Part of this loan was already paid back. Delete the payments first.");
    }
    const voidedAt = Date.now();
    const [original] = await tx
      .select()
      .from(accountLedgerRows)
      .where(and(eq(accountLedgerRows.refType, "money_entry"), eq(accountLedgerRows.refId, entryId)));
    await recordAccountChange(tx, {
      businessId,
      accountId: original!.accountId,
      amountDelta: -original!.amountDelta,
      reason: "Entry deleted",
      ...reversalOf(businessId, original!.id),
    });
    await reverseJournal(tx, { businessId, date: "original", refTypes: ["money_entry"], refId: entryId });
    await recordDeletion(tx, ctx, "money_entry", entryId, why);
    return updateRow(tx, moneyEntries, entryId, { voidedAt });
  });
}

export interface DeletedMoneyEntry {
  id: string;
  date: number;
  kind: MoneyEntryKind;
  amount: number;
  interest: number;
  accountId: string;
  accountName: string;
  loanId: string | null;
  lender: string | null;
  category: string | null;
  note: string | null;
  voidedAt: number;
  deleted: DeletedInfo;
}

/** Cash & Bank → Deleted entries: money entries deleted in a period, with who deleted each and why. */
export async function listDeletedMoneyEntries(
  db: DbClient,
  input: { businessId: string; dateStart: number; dateEnd: number; branchId?: string },
): Promise<DeletedMoneyEntry[]> {
  const rows = await db
    .select({
      id: moneyEntries.id,
      date: moneyEntries.date,
      kind: moneyEntries.kind,
      amount: moneyEntries.amount,
      interest: moneyEntries.interest,
      accountId: moneyEntries.accountId,
      accountName: accounts.name,
      loanId: moneyEntries.loanId,
      lender: loans.lender,
      category: moneyEntries.category,
      note: moneyEntries.note,
      voidedAt: moneyEntries.voidedAt,
    })
    .from(moneyEntries)
    .innerJoin(accounts, eq(accounts.id, moneyEntries.accountId))
    .leftJoin(loans, eq(loans.id, moneyEntries.loanId))
    .where(
      and(
        eq(moneyEntries.businessId, input.businessId),
        gte(moneyEntries.date, input.dateStart),
        lt(moneyEntries.date, input.dateEnd),
        isNotNull(moneyEntries.voidedAt),
        input.branchId ? eq(moneyEntries.branchId, input.branchId) : undefined,
      ),
    )
    .orderBy(desc(moneyEntries.date), desc(moneyEntries.createdAt));
  const info = await deletedInfoFor(
    db,
    input.businessId,
    "money_entry",
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({ ...r, voidedAt: r.voidedAt!, deleted: deletedInfoOf(info, r.id) }));
}

/** The shop's loans with what's still owed on each (from the books), biggest first; paid-off loans last. */
export async function listLoans(db: DbClient, businessId: string): Promise<LoanWithBalance[]> {
  const rows = await db
    .select()
    .from(loans)
    .where(and(eq(loans.businessId, businessId), isNull(loans.archivedAt)))
    .orderBy(asc(loans.createdAt), asc(loans.id));
  const owed = await loansOwed(
    db,
    businessId,
    rows.map((l) => l.id),
  );
  return rows.map((l) => ({ ...l, owed: owed.get(l.id) ?? 0 })).sort((a, b) => b.owed - a.owed);
}

/** Categories to suggest for other income: the shop's own (most used first), then the defaults it hasn't used. */
export async function listIncomeCategories(db: DbClient, businessId: string): Promise<string[]> {
  const used = (
    await db
      .select({ category: moneyEntries.category })
      .from(moneyEntries)
      .where(and(eq(moneyEntries.businessId, businessId), eq(moneyEntries.kind, "other_income")))
      .groupBy(moneyEntries.category)
      .orderBy(desc(sql`COUNT(*)`), asc(moneyEntries.category))
  ).map((r) => r.category!);
  return [...used, ...DEFAULT_INCOME_CATEGORIES.filter((c) => !used.includes(c))];
}

/** The other side of a money entry in the books (the account's own line comes from its ledger row). */
export function moneyEntryLines(entry: MoneyEntry): JournalLineInput[] {
  const { kind, amount, interest } = entry;
  switch (kind) {
    case "loan_taken":
      return [{ account: { loanId: entry.loanId! }, amount: -amount }];
    case "loan_repaid":
      return [
        { account: { loanId: entry.loanId! }, amount: amount - interest },
        { account: { expenseCategory: "Loan interest" }, amount: interest },
      ];
    case "other_income":
      return [{ account: { incomeCategory: entry.category! }, amount: -amount }];
    default:
      return [{ account: OTHER_SIDE[kind], amount: MONEY_IN_KINDS.includes(kind) ? -amount : amount }];
  }
}

/** How the entry reads in an account's history. */
function moneyReason(entry: MoneyEntry, lender?: string): string {
  switch (entry.kind) {
    case "owner_in":
      return "Owner put money in";
    case "owner_out":
      return "Owner took money out";
    case "loan_taken":
      return `Loan from ${lender}`;
    case "loan_repaid":
      return `Loan repaid to ${lender}`;
    case "other_income":
      return `Other income: ${entry.category}`;
    case "correction_in":
      return "Cash found (correction)";
    case "correction_out":
      return "Cash missing (correction)";
  }
}

export async function loanOwed(db: DbClient, businessId: string, loanId: string): Promise<number> {
  return (await loansOwed(db, businessId, [loanId])).get(loanId) ?? 0;
}

/** Paisa owed per loan: the credit balance of each loan's account in the books. */
async function loansOwed(db: DbClient, businessId: string, loanIds: string[]): Promise<Map<string, number>> {
  if (!loanIds.length) return new Map();
  const byAccount = new Map(loanIds.map((id) => [ledgerAccountIdFor(businessId, `loan:${id}`), id]));
  const rows = await db
    .select({ ledgerAccountId: journalLines.ledgerAccountId, total: sql<number>`SUM(${journalLines.amount})` })
    .from(journalLines)
    .where(and(eq(journalLines.businessId, businessId), inArray(journalLines.ledgerAccountId, [...byAccount.keys()])))
    .groupBy(journalLines.ledgerAccountId);
  return new Map(rows.map((r) => [byAccount.get(r.ledgerAccountId)!, -Number(r.total) || 0]));
}
