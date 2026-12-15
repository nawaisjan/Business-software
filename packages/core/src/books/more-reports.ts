import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  sql,
  type AnyColumn,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  accountLedger,
  auditLog,
  deletions,
  expenses,
  items,
  ledgerEvents,
  journalEntries,
  journalLines,
  ledgerAccounts,
  moneyEntries,
  parties,
  purchaseReturns,
  purchases,
  saleReturns,
  saleItems,
  sales,
  stockLedger,
  stockTransfers,
  cheques,
  manualJournals,
  users,
  type DbClient,
} from "@business-suite/db";
import type { DeletedKind, DeleteReason, LedgerAccountRole, MoneyEntryKind } from "@business-suite/types";
import { ledgerAccountIdFor } from "./chart";
import { checkPeriods, describeEntries, type Period } from "./statements";
import { booksUndoneOn } from "./post-journal";

/**
 * The other reports of step 6b (plans/research/accounting.md). Money figures follow the books'
 * dates: a document counts on its date and a delete undoes it on the books' undo date
 * (booksUndoneOn), so these add up to the same totals as Money you made and What you own and owe.
 */

const inPeriod = (column: Parameters<typeof gte>[0], p: Period) => and(gte(column, p.start), lte(column, p.end))!;
/** + on the document's date, − on the day the books undid it (the books' rule). */
const countedIn = (
  doc: { id: AnyColumn; date: AnyColumn; voidedAt: AnyColumn },
  amount: SQL | Parameters<typeof gte>[0],
  p: Period,
) => {
  const undone = booksUndoneOn(doc);
  return sql<number>`COALESCE(SUM(CASE WHEN ${inPeriod(doc.date, p)} THEN ${amount} ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN ${undone} IS NOT NULL AND ${undone} >= ${p.start} AND ${undone} <= ${p.end} THEN ${amount} ELSE 0 END), 0)`;
};
const rangeOf = (periods: Period[]) => ({
  start: Math.min(...periods.map((p) => p.start)),
  end: Math.max(...periods.map((p) => p.end)),
});

export const LIST_LIMIT = 2000;

/* ---------------- All transactions ---------------- */

export interface TransactionRow {
  entryId: string;
  date: number;
  /** What happened: "sale", "purchase", "expense", "party_payment", "money_entry"… (an undo: what it undid). */
  refType: string;
  refId: string | null;
  number: string | null;
  partyName: string | null;
  memo: string | null;
  /** A money entry's kind (see BooksLine). */
  kind: MoneyEntryKind | null;
  /** The entry's money amount (paisa): the larger side of its lines, leaving out stock and cost of goods. */
  amount: number;
  /** An undo of an earlier entry (a void, an edit). */
  reversal: boolean;
}

/** Every entry in the books for the period, newest first (at most LIST_LIMIT). */
export async function getAllTransactions(
  db: DbClient,
  businessId: string,
  period: Period,
): Promise<{ rows: TransactionRow[]; more: boolean }> {
  checkPeriods([period]);
  // The money side: a sale's stock and cost-of-goods lines would double its size.
  const money = sql`COALESCE(${ledgerAccounts.role}, '') NOT IN ('inventory', 'cogs')`;
  const picked = await db
    .select({
      entryId: journalEntries.id,
      date: journalEntries.date,
      reversesId: journalEntries.reversesId,
      debits: sql<number>`COALESCE(SUM(CASE WHEN ${money} AND ${journalLines.amount} > 0 THEN ${journalLines.amount} ELSE 0 END), 0)`,
      credits: sql<number>`COALESCE(SUM(CASE WHEN ${money} AND ${journalLines.amount} < 0 THEN -${journalLines.amount} ELSE 0 END), 0)`,
    })
    .from(journalEntries)
    .innerJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(and(eq(journalEntries.businessId, businessId), inPeriod(journalEntries.date, period)))
    .groupBy(journalEntries.id, journalEntries.date, journalEntries.reversesId, journalEntries.createdAt)
    .orderBy(desc(journalEntries.date), desc(journalEntries.createdAt), desc(journalEntries.id))
    .limit(LIST_LIMIT + 1);
  const more = picked.length > LIST_LIMIT;
  const rows = picked.slice(0, LIST_LIMIT);
  const described = await describeEntries(
    db,
    businessId,
    rows.map((r) => r.entryId),
  );
  return {
    more,
    rows: rows.map((r) => {
      const e = described.get(r.entryId)!;
      // An undo is described by what it undoes, so the row reads "Sale A-12", marked as undone.
      return {
        entryId: r.entryId,
        date: r.date,
        refType: e.undoes ?? e.refType,
        refId: e.refId,
        number: e.number,
        partyName: e.partyName,
        memo: e.memo,
        kind: e.kind,
        amount: Math.max(Number(r.debits), Number(r.credits)),
        reversal: r.reversesId != null,
      };
    }),
  };
}

/* ---------------- Loans and owner's money ---------------- */

export const MOVEMENT_GROUPS = ["loans", "owner"] as const;
export type MovementGroup = (typeof MOVEMENT_GROUPS)[number];

export interface MovementRow {
  ledgerAccountId: string;
  name: string;
  /** Balances read the way the owner thinks of them: a loan owed, owner's money in the business. */
  opening: number;
  /** Borrowed / put in. */
  increase: number;
  /** Repaid / taken out. */
  decrease: number;
  closing: number;
  /** Loans: interest paid in the period (an expense, not part of the balance). */
  interest?: number;
}

const GROUP_ROLES: Record<MovementGroup, LedgerAccountRole[]> = {
  loans: ["loan"],
  owner: ["opening_balance_equity", "owner_capital", "drawings"],
};

/** Start, money in, money out and end for each loan, or for the owner's money accounts. */
export async function getAccountMovements(
  db: DbClient,
  businessId: string,
  group: MovementGroup,
  period: Period,
): Promise<MovementRow[]> {
  checkPeriods([period]);
  if (!MOVEMENT_GROUPS.includes(group)) throw new Error("That report can't be opened.");
  const before = lt(journalLines.date, period.start);
  const during = inPeriod(journalLines.date, period);
  const sums = await db
    .select({
      id: ledgerAccounts.id,
      name: ledgerAccounts.name,
      opening: sql<number>`COALESCE(SUM(CASE WHEN ${before} THEN ${journalLines.amount} ELSE 0 END), 0)`,
      debits: sql<number>`COALESCE(SUM(CASE WHEN ${during} AND ${journalLines.amount} > 0 THEN ${journalLines.amount} ELSE 0 END), 0)`,
      credits: sql<number>`COALESCE(SUM(CASE WHEN ${during} AND ${journalLines.amount} < 0 THEN ${journalLines.amount} ELSE 0 END), 0)`,
    })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(
      and(
        eq(journalLines.businessId, businessId),
        inArray(ledgerAccounts.role, GROUP_ROLES[group]),
        lte(journalLines.date, period.end),
      ),
    )
    .groupBy(ledgerAccounts.id, ledgerAccounts.name)
    .orderBy(asc(ledgerAccounts.name));

  // Loans and owner's money are credit balances: credits increase them.
  const rows: MovementRow[] = sums
    .map((r) => {
      const opening = -Number(r.opening) || 0;
      const increase = -Number(r.credits) || 0;
      const decrease = Number(r.debits);
      return { ledgerAccountId: r.id, name: r.name, opening, increase, decrease, closing: opening + increase - decrease };
    })
    .filter((r) => r.opening || r.increase || r.decrease);

  if (group === "loans") {
    const interest = await db
      .select({
        loanId: moneyEntries.loanId,
        total: countedIn(moneyEntries, moneyEntries.interest, period),
      })
      .from(moneyEntries)
      .where(and(eq(moneyEntries.businessId, businessId), eq(moneyEntries.kind, "loan_repaid"), isNotNull(moneyEntries.loanId)))
      .groupBy(moneyEntries.loanId);
    const byAccount = new Map(interest.map((i) => [ledgerAccountIdFor(businessId, `loan:${i.loanId}`), Number(i.total)]));
    for (const r of rows) r.interest = byAccount.get(r.ledgerAccountId) ?? 0;
  }
  return rows;
}

/* ---------------- Sales by customer, purchases by supplier ---------------- */

export const PARTY_SIDES = ["customers", "suppliers"] as const;
export type PartySide = (typeof PARTY_SIDES)[number];

export interface PartyTotalsRow {
  /** null = walk-in customers (bills without a customer). */
  partyId: string | null;
  name: string | null;
  /** Without sales tax, after voids and returns, per period. */
  amounts: number[];
}

/** Sales per customer (or purchases per supplier) for each period, biggest first. */
export async function getPartyTotals(
  db: DbClient,
  businessId: string,
  side: PartySide,
  periods: Period[],
): Promise<PartyTotalsRow[]> {
  checkPeriods(periods);
  if (!PARTY_SIDES.includes(side)) throw new Error("That report can't be opened.");
  const { start, end } = rangeOf(periods);
  const rows = new Map<string, PartyTotalsRow>();
  const add = (partyId: string | null, name: string | null, i: number, amount: number) => {
    const key = partyId ?? "";
    const row = rows.get(key) ?? { partyId, name, amounts: periods.map(() => 0) };
    row.amounts[i] = row.amounts[i]! + amount;
    rows.set(key, row);
  };

  for (const [i, p] of periods.entries()) {
    if (side === "customers") {
      const billed = await db
        .select({
          partyId: sales.partyId,
          name: parties.name,
          amount: countedIn(sales, sql`${sales.total} - ${sales.tax} - ${sales.furtherTax} - ${sales.advanceTax}`, p),
        })
        .from(sales)
        .leftJoin(parties, eq(parties.id, sales.partyId))
        .where(
          and(
            eq(sales.businessId, businessId),
            lte(sales.date, end),
            sql`(${sales.date} >= ${start} OR ${booksUndoneOn(sales)} >= ${start})`,
          ),
        )
        .groupBy(sales.partyId, parties.name);
      for (const r of billed) add(r.partyId, r.name, i, Number(r.amount));
      const returned = await db
        .select({
          partyId: saleReturns.partyId,
          name: parties.name,
          amount: countedIn(
            saleReturns,
            sql`${saleReturns.total} - ${saleReturns.tax} - ${saleReturns.furtherTax} - ${saleReturns.advanceTax}`,
            p,
          ),
        })
        .from(saleReturns)
        .leftJoin(parties, eq(parties.id, saleReturns.partyId))
        .where(
          and(
            eq(saleReturns.businessId, businessId),
            lte(saleReturns.date, end),
            sql`(${saleReturns.date} >= ${start} OR ${booksUndoneOn(saleReturns)} >= ${start})`,
          ),
        )
        .groupBy(saleReturns.partyId, parties.name);
      for (const r of returned) add(r.partyId, r.name, i, -Number(r.amount));
    } else {
      const billed = await db
        .select({
          partyId: purchases.partyId,
          name: parties.name,
          amount: countedIn(purchases, sql`${purchases.total} - ${purchases.tax}`, p),
        })
        .from(purchases)
        .leftJoin(parties, eq(parties.id, purchases.partyId))
        .where(
          and(
            eq(purchases.businessId, businessId),
            lte(purchases.date, end),
            sql`(${purchases.date} >= ${start} OR ${booksUndoneOn(purchases)} >= ${start})`,
          ),
        )
        .groupBy(purchases.partyId, parties.name);
      for (const r of billed) add(r.partyId, r.name, i, Number(r.amount));
      const returned = await db
        .select({
          partyId: purchaseReturns.partyId,
          name: parties.name,
          amount: countedIn(purchaseReturns, sql`${purchaseReturns.total} - ${purchaseReturns.tax}`, p),
        })
        .from(purchaseReturns)
        .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
        .where(
          and(
            eq(purchaseReturns.businessId, businessId),
            lte(purchaseReturns.date, end),
            sql`(${purchaseReturns.date} >= ${start} OR ${booksUndoneOn(purchaseReturns)} >= ${start})`,
          ),
        )
        .groupBy(purchaseReturns.partyId, parties.name);
      for (const r of returned) add(r.partyId, r.name, i, -Number(r.amount));
    }
  }
  return [...rows.values()]
    .filter((r) => r.amounts.some((a) => a !== 0))
    .sort((a, b) => b.amounts[0]! - a.amounts[0]! || (a.name ?? "").localeCompare(b.name ?? ""));
}

/* ---------------- Discounts ---------------- */

export interface DiscountsReport {
  /** Discounts on sale bills (after voids), per period. */
  onBills: number[];
  /** Knocked off when customers settled their khata ("Discounts to customers"). */
  onSettling: number[];
  /** Given by suppliers ("Discounts from suppliers"). */
  fromSuppliers: number[];
}

/** Discounts given and received for each period. */
export async function getDiscounts(db: DbClient, businessId: string, periods: Period[]): Promise<DiscountsReport> {
  checkPeriods(periods);
  const report: DiscountsReport = { onBills: [], onSettling: [], fromSuppliers: [] };
  // Discounts on single items, per bill.
  const onItems = db
    .select({ saleId: saleItems.saleId, total: sql<number>`SUM(${saleItems.itemDiscount})`.as("item_discounts") })
    .from(saleItems)
    .where(gt(saleItems.itemDiscount, 0))
    .groupBy(saleItems.saleId)
    .as("on_items");
  for (const p of periods) {
    const [bills] = await db
      .select({ total: countedIn(sales, sql`(${sales.discount} + COALESCE(${onItems.total}, 0))`, p) })
      .from(sales)
      .leftJoin(onItems, eq(onItems.saleId, sales.id))
      .where(eq(sales.businessId, businessId));
    const books = await db
      .select({ role: ledgerAccounts.role, total: sql<number>`COALESCE(SUM(${journalLines.amount}), 0)` })
      .from(journalLines)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
      .where(
        and(
          eq(journalLines.businessId, businessId),
          inArray(ledgerAccounts.role, ["discount_allowed", "discount_received"]),
          inPeriod(journalLines.date, p),
        ),
      )
      .groupBy(ledgerAccounts.role);
    const booked = (role: string) => Number(books.find((b) => b.role === role)?.total ?? 0);
    report.onBills.push(Number(bills?.total ?? 0));
    report.onSettling.push(booked("discount_allowed"));
    report.fromSuppliers.push(-booked("discount_received") || 0);
  }
  return report;
}

/* ---------------- Voids and returns ---------------- */

export interface VoidOrReturnRow {
  id: string;
  /** A deleted sale ("void"), purchase, expense, money entry or khata payment, or a return. */
  kind:
    | "void"
    | "purchase"
    | "expense"
    | "money"
    | "payment"
    | "saleReturn"
    | "purchaseReturn"
    | "saleReturnDeleted"
    | "purchaseReturnDeleted"
    /** A stock in/out deleted; detail = "Chai Cup +10". */
    | "stockAdjustment"
    /** A transfer taken back while on the way. */
    | "transferTakenBack"
    | "chequeCancelled"
    /** A cleared cheque's clearing undone (cleared by mistake). */
    | "chequeUnclear"
    /** A manual books entry undone; detail = its note. */
    | "journal";
  date: number;
  /** The bill or return number; "" for an entry without one. */
  number: string;
  /** For a return: the original bill's number, when known. */
  against: string | null;
  /** For a return: the original bill (sale or purchase), when it had one. */
  billId: string | null;
  /** What it was: an expense's category, a money entry's kind (MoneyEntryKind); null otherwise. */
  detail: string | null;
  partyName: string | null;
  /** Paisa: the deleted bill's total or entry's amount, the refund, or the stock's value; null when there's none (a transfer, a books entry). */
  amount: number | null;
  /** Who did it, when known. */
  byName: string | null;
  /** A return's reason as typed. */
  reason: string | null;
  /** A delete's reason (plans/research/bills.md "Deleted bills"); null for a return or an old delete. */
  why: { reason: DeleteReason; note: string | null } | null;
  /** A deleted entry was made again ("Bring back"), so it can't be brought back twice. */
  remade: boolean;
}

const replacement = alias(sales, "replacement");
/** A return's original bill number. */
const original = sql<string>`(SELECT ${sales.invoiceNumber} FROM ${sales} WHERE ${sales.id} = ${saleReturns.saleId})`;
const bought = sql<string>`(SELECT ${purchases.billNumber} FROM ${purchases} WHERE ${purchases.id} = ${purchaseReturns.purchaseId})`;
const deleter = alias(users, "deleter");

/**
 * Deleted entries and returns (plans/research/bills.md "Deleted bills"): every bill or entry a
 * person deleted in the period, with who and why, and every return, newest first. An edit's old
 * bill isn't a delete: it's left out.
 */
export async function getVoidsAndReturns(db: DbClient, businessId: string, period: Period): Promise<VoidOrReturnRow[]> {
  checkPeriods([period]);
  const voids = await db
    .select({
      id: sales.id,
      date: sales.voidedAt,
      number: sales.invoiceNumber,
      partyName: parties.name,
      amount: sales.total,
      byName: sql<string | null>`COALESCE(${deleter.name}, ${auditLog.userName})`,
      deleteReason: sales.voidReason,
      deleteNote: sales.voidNote,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .leftJoin(deleter, eq(deleter.id, sales.voidedBy))
    // Bills deleted before who and why were kept: the audit log knows who.
    .leftJoin(auditLog, and(eq(auditLog.action, "sale.void"), eq(auditLog.entityId, sales.id)))
    .where(
      and(
        eq(sales.businessId, businessId),
        isNotNull(sales.voidedAt),
        inPeriod(sales.voidedAt, period),
        notExists(db.select({ id: replacement.id }).from(replacement).where(eq(replacement.replacesSaleId, sales.id))),
      ),
    );
  const deleted = await getDeletedEntries(db, businessId, period);
  const saleBack = await db
    .select({
      id: saleReturns.id,
      date: saleReturns.date,
      number: saleReturns.returnNumber,
      against: original,
      billId: saleReturns.saleId,
      partyName: parties.name,
      amount: saleReturns.total,
      byName: users.name,
      reason: saleReturns.reason,
    })
    .from(saleReturns)
    .leftJoin(parties, eq(parties.id, saleReturns.partyId))
    .leftJoin(users, eq(users.id, saleReturns.createdBy))
    .where(and(eq(saleReturns.businessId, businessId), isNull(saleReturns.voidedAt), inPeriod(saleReturns.date, period)));
  const purchaseBack = await db
    .select({
      id: purchaseReturns.id,
      date: purchaseReturns.date,
      number: purchaseReturns.returnNumber,
      against: bought,
      billId: purchaseReturns.purchaseId,
      partyName: parties.name,
      amount: purchaseReturns.total,
      byName: users.name,
      reason: purchaseReturns.reason,
    })
    .from(purchaseReturns)
    .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
    .leftJoin(users, eq(users.id, purchaseReturns.createdBy))
    .where(
      and(eq(purchaseReturns.businessId, businessId), isNull(purchaseReturns.voidedAt), inPeriod(purchaseReturns.date, period)),
    );
  const returned = { detail: null, why: null, remade: false };
  return [
    ...voids.map(({ deleteReason, deleteNote, ...r }): VoidOrReturnRow => ({
      ...r,
      date: r.date!,
      kind: "void",
      against: null,
      billId: null,
      remade: false,
      detail: null,
      reason: null,
      why: deleteReason ? { reason: deleteReason, note: deleteNote } : null,
    })),
    ...deleted,
    ...saleBack.map((r): VoidOrReturnRow => ({ ...r, ...returned, kind: "saleReturn" })),
    ...purchaseBack.map((r): VoidOrReturnRow => ({ ...r, ...returned, kind: "purchaseReturn" })),
  ].sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
}

/** Purchases, returns, expenses, money entries and khata payments deleted in the period (the `deletions` record). */
async function getDeletedEntries(db: DbClient, businessId: string, period: Period): Promise<VoidOrReturnRow[]> {
  const base = {
    id: deletions.refId,
    date: deletions.createdAt,
    byName: users.name,
    deleteReason: deletions.reason,
    deleteNote: deletions.note,
    remadeAsId: deletions.remadeAsId,
  };
  const recorded = (kind: DeletedKind) =>
    and(eq(deletions.businessId, businessId), eq(deletions.kind, kind), inPeriod(deletions.createdAt, period));
  const [
    purchaseRows,
    saleReturnRows,
    purchaseReturnRows,
    expenseRows,
    moneyRows,
    paymentRows,
    stockRows,
    transferRows,
    chequeRows,
    clearingRows,
    journalRows,
  ] = await Promise.all([
    db
      .select({ ...base, number: purchases.billNumber, partyName: parties.name, amount: purchases.total })
      .from(deletions)
      .innerJoin(purchases, eq(purchases.id, deletions.refId))
      .leftJoin(parties, eq(parties.id, purchases.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("purchase")),
    db
      .select({
        ...base,
        number: saleReturns.returnNumber,
        against: original,
        billId: saleReturns.saleId,
        partyName: parties.name,
        amount: saleReturns.total,
      })
      .from(deletions)
      .innerJoin(saleReturns, eq(saleReturns.id, deletions.refId))
      .leftJoin(parties, eq(parties.id, saleReturns.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("sale_return")),
    db
      .select({
        ...base,
        number: purchaseReturns.returnNumber,
        against: bought,
        billId: purchaseReturns.purchaseId,
        partyName: parties.name,
        amount: purchaseReturns.total,
      })
      .from(deletions)
      .innerJoin(purchaseReturns, eq(purchaseReturns.id, deletions.refId))
      .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("purchase_return")),
    db
      .select({ ...base, detail: expenses.category, partyName: parties.name, amount: expenses.amount })
      .from(deletions)
      .innerJoin(expenses, eq(expenses.id, deletions.refId))
      .leftJoin(parties, eq(parties.id, expenses.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("expense")),
    db
      .select({ ...base, detail: moneyEntries.kind, amount: moneyEntries.amount })
      .from(deletions)
      .innerJoin(moneyEntries, eq(moneyEntries.id, deletions.refId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("money_entry")),
    db
      .select({ ...base, partyName: parties.name, amount: accountLedger.amountDelta })
      .from(deletions)
      .innerJoin(ledgerEvents, eq(ledgerEvents.id, deletions.refId))
      .innerJoin(parties, eq(parties.id, ledgerEvents.partyId))
      .leftJoin(accountLedger, and(eq(accountLedger.refType, "payment"), eq(accountLedger.refId, ledgerEvents.id)))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("party_payment")),
    db
      .select({ ...base, name: items.name, qty: stockLedger.changeQty, amount: stockLedger.valueDelta })
      .from(deletions)
      .innerJoin(stockLedger, eq(stockLedger.id, deletions.refId))
      .innerJoin(items, eq(items.id, stockLedger.itemId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("stock_adjustment")),
    db
      .select({ ...base, number: stockTransfers.number, amount: sql<null>`NULL` })
      .from(deletions)
      .innerJoin(stockTransfers, eq(stockTransfers.id, deletions.refId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("stock_transfer")),
    db
      .select({ ...base, number: cheques.number, detail: cheques.bank, partyName: parties.name, amount: cheques.amount })
      .from(deletions)
      .innerJoin(cheques, eq(cheques.id, deletions.refId))
      .leftJoin(parties, eq(parties.id, cheques.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("cheque")),
    db
      .select({
        ...base,
        number: cheques.number,
        detail: cheques.bank,
        partyName: parties.name,
        amount: cheques.amount,
      })
      .from(deletions)
      .innerJoin(ledgerEvents, eq(ledgerEvents.id, deletions.refId))
      .innerJoin(cheques, eq(cheques.id, ledgerEvents.refId))
      .leftJoin(parties, eq(parties.id, cheques.partyId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("cheque_clearing")),
    db
      .select({ ...base, number: manualJournals.number, detail: manualJournals.note, amount: sql<null>`NULL` })
      .from(deletions)
      .innerJoin(manualJournals, eq(manualJournals.id, deletions.refId))
      .leftJoin(users, eq(users.id, deletions.deletedBy))
      .where(recorded("manual_journal")),
  ]);
  const row = (
    kind: VoidOrReturnRow["kind"],
    {
      deleteReason,
      deleteNote,
      remadeAsId,
      ...r
    }: {
      id: string;
      date: number;
      byName: string | null;
      deleteReason: DeleteReason;
      deleteNote: string | null;
      remadeAsId: string | null;
      amount: number | null;
    },
    rest: {
      number?: string | null;
      against?: string | null;
      billId?: string | null;
      detail?: string | null;
      partyName?: string | null;
    },
  ): VoidOrReturnRow => ({
    ...r,
    kind,
    amount: r.amount == null ? null : Math.abs(r.amount),
    number: rest.number ?? "",
    against: rest.against ?? null,
    billId: rest.billId ?? null,
    detail: rest.detail ?? null,
    partyName: rest.partyName ?? null,
    reason: null,
    why: { reason: deleteReason, note: deleteNote },
    remade: !!remadeAsId,
  });
  return [
    ...purchaseRows.map((r) => row("purchase", r, r)),
    ...saleReturnRows.map((r) => row("saleReturnDeleted", r, r)),
    ...purchaseReturnRows.map((r) => row("purchaseReturnDeleted", r, r)),
    ...expenseRows.map((r) => row("expense", r, r)),
    ...moneyRows.map((r) => row("money", r, r)),
    ...paymentRows.map((r) => row("payment", r, r)),
    // Stock with no cost known has no value to show.
    ...stockRows.map((r) =>
      row(
        "stockAdjustment",
        { ...r, amount: r.amount || null },
        { detail: `${r.name} ${r.qty > 0 ? "+" : "−"}${Math.abs(r.qty)}` },
      ),
    ),
    ...transferRows.map((r) => row("transferTakenBack", r, r)),
    ...chequeRows.map((r) => row("chequeCancelled", r, r)),
    ...clearingRows.map((r) => row("chequeUnclear", r, r)),
    ...journalRows.map((r) => row("journal", r, r)),
  ];
}

/* ---------------- Stock movement ---------------- */

export interface StockMovementRow {
  itemId: string;
  name: string;
  openingQty: number;
  openingValue: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  closingQty: number;
  closingValue: number;
}

/**
 * Each item's stock at the start, what came in and went out, and the end, in quantity and value.
 * Dated like the books (the document's date), so the value column adds up to the Stock figure.
 */
export async function getStockMovement(db: DbClient, businessId: string, period: Period): Promise<StockMovementRow[]> {
  checkPeriods([period]);
  // Stock moved without a cost (sold before costing) has no line in the books: it counts on the day it moved.
  const date = sql<number>`COALESCE(${journalLines.date}, ${stockLedger.createdAt})`;
  const before = sql`${date} < ${period.start}`;
  const during = sql`${date} >= ${period.start} AND ${date} <= ${period.end}`;
  const cell = (when: SQL, column: typeof stockLedger.changeQty | typeof stockLedger.valueDelta) =>
    sql<number>`COALESCE(SUM(CASE WHEN ${when} THEN ${column} ELSE 0 END), 0)`;
  const isIn = sql`${during} AND ${stockLedger.changeQty} > 0`;
  const isOut = sql`${during} AND ${stockLedger.changeQty} <= 0`;
  const rows = await db
    .select({
      itemId: items.id,
      name: items.name,
      openingQty: cell(before, stockLedger.changeQty),
      openingValue: cell(before, stockLedger.valueDelta),
      inQty: cell(isIn, stockLedger.changeQty),
      inValue: cell(isIn, stockLedger.valueDelta),
      outQty: cell(isOut, stockLedger.changeQty),
      outValue: cell(isOut, stockLedger.valueDelta),
    })
    .from(stockLedger)
    .leftJoin(journalLines, eq(journalLines.sourceRowId, stockLedger.id))
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .where(and(eq(stockLedger.businessId, businessId), sql`${date} <= ${period.end}`))
    .groupBy(items.id, items.name)
    .orderBy(asc(items.name));
  return rows
    .map((r) => {
      const n = (v: number) => Number(v) || 0;
      const row = {
        itemId: r.itemId,
        name: r.name,
        openingQty: n(r.openingQty),
        openingValue: n(r.openingValue),
        inQty: n(r.inQty),
        inValue: n(r.inValue),
        outQty: -n(r.outQty) || 0,
        outValue: -n(r.outValue) || 0,
      };
      return {
        ...row,
        closingQty: row.openingQty + row.inQty - row.outQty,
        closingValue: row.openingValue + row.inValue - row.outValue,
      };
    })
    .filter((r) => r.openingQty || r.openingValue || r.inQty || r.outQty || r.inValue || r.outValue);
}
