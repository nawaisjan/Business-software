import { and, asc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import {
  accountLedger,
  businesses,
  cheques,
  expenses,
  loans,
  moneyEntries,
  journalEntries,
  journalLines,
  ledgerAccounts,
  ledgerEvents,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  stockLedger,
  type DbClient,
} from "@business-suite/db";
import type { StockAdjustmentReason } from "@business-suite/types";
import { formatMoney } from "@business-suite/types";
import { withTransaction } from "../lib/db";
import { postJournal, reverseJournal, type PostJournalInput } from "./post-journal";
import { postStockAdjustment } from "./stock-adjustment";
import { getTrialBalance } from "./trial-balance";
import { moneyEntryLines } from "../accounts/money-entries";
import { postLoanStart } from "./starting-balances";

interface Row {
  id: string;
  kind: "cash" | "khata" | "stock";
  refType: string | null;
  refId: string | null;
  createdAt: number;
  amount: number;
  adjustmentReason: StockAdjustmentReason | null;
}

/** A sale's own money rows are written with it; rows a minute or more apart are payments collected on another day. */
const SAME_SAVE_MS = 60_000;

export interface HistoryResult {
  /** Entries written now (0 when everything was already in the books). */
  entries: number;
  /** Ledger rows no rule recognised, by refType: left out of the books, for a person to look at. */
  leftover: { refType: string | null; rows: number }[];
}

/**
 * Puts a shop's records saved before the books existed into the books (plans/research/accounting.md,
 * step 3), with the same rules as live posting. Safe to run again: only rows not in the books yet are
 * posted, and their entries get ids fixed by the rows, so two tills doing it for the same history agree.
 */
export async function postHistoryToBooks(db: DbClient, businessId: string): Promise<HistoryResult> {
  return withTransaction(db, async (tx) => {
    const pool = new RowPool(await unpostedRows(tx, businessId));
    // An exchange return of damaged goods writes no ledger rows (the credit is used on a later sale).
    const returnsPosted = new Set(
      (
        await tx
          .select({ refId: journalEntries.refId })
          .from(journalEntries)
          .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.refType, "sale_return")))
      ).map((e) => e.refId),
    );
    const exchangesUnposted = (
      await tx
        .select({ id: saleReturns.id })
        .from(saleReturns)
        .where(and(eq(saleReturns.businessId, businessId), eq(saleReturns.refundMethod, "exchange")))
    ).some((r) => !returnsPosted.has(r.id));
    // A loan already running at the start has no ledger rows either: only its starting amount.
    const loansStarted = new Set(
      (
        await tx
          .select({ refId: journalEntries.refId })
          .from(journalEntries)
          .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.refType, "loan_start")))
      ).map((e) => e.refId),
    );
    const loansUnstarted = (
      await tx
        .select()
        .from(loans)
        .where(and(eq(loans.businessId, businessId), ne(loans.startingOwed, 0)))
    ).filter((l) => !loansStarted.has(l.id));
    if (pool.isEmpty() && !exchangesUnposted && !loansUnstarted.length) return { entries: 0, leftover: [] };
    let entries = 0;
    if (loansUnstarted.length) {
      const [business] = await tx
        .select({ asOf: businesses.startingBalancesDate })
        .from(businesses)
        .where(eq(businesses.id, businessId));
      for (const l of loansUnstarted) {
        if (await postLoanStart(tx, businessId, l.id, l.startingOwed, business?.asOf ?? l.createdAt, true)) entries++;
      }
    }
    /** `always`: post even without ledger rows (a document whose effect is only on the other side). */
    const post = async (rows: Row[], input: Omit<PostJournalInput, "businessId" | "history" | "fromLedgers">, always = false) => {
      if (!rows.length && !always) return;
      if (await postJournal(tx, { ...input, businessId, history: true, fromLedgers: [{ rowIds: rows.map((r) => r.id) }] }))
        entries++;
    };
    /** The reversal rows written for `rows` (a void, edit or delete), posted as the mirror of their entry. */
    const undo = async (rows: Row[], refTypes: string[], refId: string, date?: number | null) => {
      const reversals = pool.takeReversals(rows.map((r) => r.id));
      if (!reversals.length) return;
      await reverseJournal(tx, { businessId, date: date ?? reversals[0]!.createdAt, refTypes, refId, history: true });
      entries++;
    };
    const stockValue = (rows: Row[]) => rows.filter((r) => r.kind === "stock").reduce((s, r) => s + r.amount, 0);

    // Starting balances: customers' and suppliers' khata, cash/bank accounts, opening stock, the costing baseline.
    for (const refType of ["opening_balance", "account", "item", "costing_baseline"]) {
      for (const rows of pool.takeAll(refType)) {
        await post(rows, { date: rows[0]!.createdAt, refType, refId: rows[0]!.refId, balanceTo: "opening_balance_equity" });
      }
    }

    for (const p of await tx
      .select()
      .from(purchases)
      .where(eq(purchases.businessId, businessId))
      .orderBy(asc(purchases.createdAt), asc(purchases.id))) {
      const rows = [...pool.take("purchase", p.id), ...pool.take("payment", p.id)];
      await post(rows, {
        date: p.date,
        refType: "purchase",
        refId: p.id,
        lines: [{ account: "input_tax", amount: p.tax }],
        balanceTo: "cogs",
      });
      if (p.voidedAt) await undo(rows, ["purchase"], p.id, p.voidedAt);
    }

    const creditUsed = new Map<string, number>();
    for (const r of await tx
      .select({ saleId: saleReturns.exchangeSaleId, total: saleReturns.total })
      .from(saleReturns)
      .where(and(eq(saleReturns.businessId, businessId), isNotNull(saleReturns.exchangeSaleId)))) {
      creditUsed.set(r.saleId!, (creditUsed.get(r.saleId!) ?? 0) + r.total);
    }
    for (const s of await tx
      .select()
      .from(sales)
      .where(eq(sales.businessId, businessId))
      .orderBy(asc(sales.createdAt), asc(sales.id))) {
      const rows = [...pool.take("sale", s.id), ...pool.take("payment", s.id)];
      if (!rows.length) continue;
      const owed = s.partyId ? "round_off" : "receivable"; // a walk-in's unpaid amount has no khata
      if (s.voidedAt) {
        // Voided: it and its reversal cancel out, so they go in together and change no balance.
        await post([...rows, ...pool.takeReversals(rows.map((r) => r.id))], {
          date: s.date,
          refType: "sale",
          refId: s.id,
          memo: "Voided",
          balanceTo: "round_off",
        });
        continue;
      }
      // Paid with the bill: saved with it, or (since 2026-12) dated exactly like the bill.
      const atSave = rows.filter(
        (r) => r.kind === "stock" || r.createdAt === s.date || Math.abs(r.createdAt - s.createdAt) <= SAME_SAVE_MS,
      );
      await post(atSave, {
        date: s.date,
        refType: "sale",
        refId: s.id,
        lines: [
          { account: "customer_credit", amount: creditUsed.get(s.id) ?? 0 },
          { account: "sales", amount: -(s.total - s.tax - s.furtherTax - s.advanceTax) },
          { account: "tax_payable", amount: -(s.tax + s.furtherTax) },
          { account: "advance_tax_payable", amount: -s.advanceTax },
          { account: "cogs", amount: -stockValue(atSave) },
        ],
        balanceTo: owed,
      });
      for (const group of groupBy(
        rows.filter((r) => !atSave.includes(r)),
        (r) => String(r.createdAt),
      )) {
        await post(group, { date: group[0]!.createdAt, refType: "sale_payment", refId: s.id, balanceTo: owed });
      }
    }

    for (const r of await tx
      .select()
      .from(saleReturns)
      .where(eq(saleReturns.businessId, businessId))
      .orderBy(asc(saleReturns.createdAt), asc(saleReturns.id))) {
      if (returnsPosted.has(r.id)) continue;
      const rows = pool.take("sale_return", r.id);
      await post(
        rows,
        {
          date: r.date,
          refType: "sale_return",
          refId: r.id,
          lines: [
            { account: "sales", amount: r.total - r.tax - r.furtherTax - r.advanceTax },
            { account: "tax_payable", amount: r.tax + r.furtherTax },
            { account: "advance_tax_payable", amount: r.advanceTax },
            { account: "cogs", amount: -stockValue(rows) },
            { account: "customer_credit", amount: r.refundMethod === "exchange" ? -r.total : 0 },
          ],
          balanceTo: "round_off",
        },
        true,
      );
      if (r.voidedAt) await undo(rows, ["sale_return"], r.id, r.voidedAt);
    }

    for (const r of await tx
      .select()
      .from(purchaseReturns)
      .where(eq(purchaseReturns.businessId, businessId))
      .orderBy(asc(purchaseReturns.createdAt), asc(purchaseReturns.id))) {
      const rows = pool.take("purchase_return", r.id);
      await post(rows, {
        date: r.date,
        refType: "purchase_return",
        refId: r.id,
        lines: [{ account: "input_tax", amount: -r.tax }],
        balanceTo: "round_off",
      });
      if (r.voidedAt) await undo(rows, ["purchase_return"], r.id, r.voidedAt);
    }

    // Khata payments (You Got / You Gave): the khata row is the document.
    for (const entry of pool.take("payment", null)) {
      const rows = [entry, ...pool.take("payment", entry.id), ...pool.take("settlement_discount", entry.id)];
      const discounts = rows.filter((r) => r.refType === "settlement_discount");
      await post(rows, {
        date: entry.createdAt,
        refType: "party_payment",
        refId: entry.id,
        lines: discounts.map((d) => ({
          account: entry.amount < 0 ? "discount_allowed" : "discount_received",
          amount: -d.amount,
        })),
      });
      await undo(rows, ["party_payment"], entry.id);
    }

    for (const c of await tx.select({ id: cheques.id }).from(cheques).where(eq(cheques.businessId, businessId))) {
      // Clear, bounce, clear again: each clearing, then the reversal that undid it.
      for (const clearing of groupBy(pool.take("cheque", c.id), (r) => String(r.createdAt))) {
        await post(clearing, { date: clearing[0]!.createdAt, refType: "cheque", refId: c.id });
        await undo(clearing, ["cheque"], c.id);
      }
      for (const charge of pool.take("cheque_charge", c.id)) {
        await post([charge], { date: charge.createdAt, refType: "cheque_charge", refId: c.id, balanceTo: "other_income" });
      }
    }

    for (const e of await tx
      .select()
      .from(expenses)
      .where(eq(expenses.businessId, businessId))
      .orderBy(asc(expenses.createdAt), asc(expenses.id))) {
      const rows = pool.take("expense", e.id);
      await post(rows, { date: e.date, refType: "expense", refId: e.id, balanceTo: { expenseCategory: e.category } });
      if (e.voidedAt) await undo(rows, ["expense"], e.id, e.voidedAt);
    }

    for (const m of await tx
      .select()
      .from(moneyEntries)
      .where(eq(moneyEntries.businessId, businessId))
      .orderBy(asc(moneyEntries.createdAt), asc(moneyEntries.id))) {
      const rows = pool.take("money_entry", m.id);
      await post(rows, { date: m.date, refType: "money_entry", refId: m.id, lines: moneyEntryLines(m) });
      if (m.voidedAt) await undo(rows, ["money_entry"], m.id, m.voidedAt);
    }

    // Cash in/out by hand from before money entries had kinds.
    for (const row of pool.takeAll("manual").flat()) {
      await post([row], {
        date: row.createdAt,
        refType: "manual",
        refId: row.id,
        balanceTo: row.amount > 0 ? "other_income" : { expenseCategory: "Other expenses" },
      });
    }
    for (const refType of ["transfer", "shift_open", "shift_close"]) {
      for (const rows of pool.takeAll(refType)) {
        await post(rows, { date: rows[0]!.createdAt, refType, refId: rows[0]!.refId, balanceTo: "cash_over_short" });
      }
    }

    // Stock in/out (each row its own document), bulk count corrections and stock written off on a
    // transfer, then their undos.
    for (const refType of ["adjustment", "bulk_update", "stock_transfer", null]) {
      for (const row of pool.takeAll(refType).flat()) {
        if (row.kind !== "stock") {
          pool.keep(row); // not a stock change: reported as left over
          continue;
        }
        if (
          await postStockAdjustment(
            tx,
            businessId,
            { id: row.id, valueDelta: row.amount, adjustmentReason: row.adjustmentReason },
            row.createdAt,
            true,
          )
        ) {
          entries++;
        }
        await undo([row], ["adjustment"], row.id);
      }
    }

    return { entries, leftover: pool.leftover() };
  });
}

/** Runs postHistoryToBooks for every shop in the database (at start-up, after migrations). */
export async function postHistoryForAllBusinesses(db: DbClient): Promise<Record<string, HistoryResult>> {
  const results: Record<string, HistoryResult> = {};
  for (const b of await db
    .select({ id: businesses.id })
    .from(businesses)
    .orderBy(asc(businesses.createdAt), asc(businesses.id))) {
    results[b.id] = await postHistoryToBooks(db, b.id);
  }
  return results;
}

/**
 * Checks the books against the ledgers they come from (plans/research/accounting.md, step 3):
 * every row posted, the trial balance balanced, stock, each cash/bank account and each party's
 * khata equal. Returns what disagrees, in plain words (empty: all good).
 */
export async function checkBooks(db: DbClient, businessId: string): Promise<string[]> {
  const problems: string[] = [];
  const unposted = await unpostedRows(db, businessId);
  if (unposted.length) problems.push(`${unposted.length} ledger rows aren't in the books yet.`);

  const tb = await getTrialBalance(db, businessId);
  const off = tb.reduce((s, r) => s + r.balance, 0);
  if (off !== 0) problems.push(`The trial balance is off by ${formatMoney(off)}.`);
  const total = (role: string) => tb.filter((r) => r.role === role).reduce((s, r) => s + r.balance, 0);

  const [stock] = await db
    .select({ v: sql<number>`COALESCE(SUM(${stockLedger.valueDelta}), 0)` })
    .from(stockLedger)
    .where(eq(stockLedger.businessId, businessId));
  if (total("inventory") !== Number(stock!.v))
    problems.push(
      `Stock in the books is ${formatMoney(total("inventory"))}, the stock ledger says ${formatMoney(Number(stock!.v))}.`,
    );

  const books = (column: typeof journalLines.partyId | typeof ledgerAccounts.accountId) =>
    db
      .select({ key: column, v: sql<number>`SUM(${journalLines.amount})` })
      .from(journalLines)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
      .where(and(eq(journalLines.businessId, businessId), isNotNull(column)))
      .groupBy(column);
  const compare = async (what: string, own: { key: string | null; v: number }[], booked: { key: string | null; v: number }[]) => {
    const bookedBy = new Map(booked.map((b) => [b.key, Number(b.v)]));
    for (const o of own) {
      if ((bookedBy.get(o.key) ?? 0) !== Number(o.v))
        problems.push(
          `${what} ${o.key}: the books say ${formatMoney(bookedBy.get(o.key) ?? 0)}, its ledger ${formatMoney(Number(o.v))}.`,
        );
    }
  };
  await compare(
    "Account",
    await db
      .select({ key: accountLedger.accountId, v: sql<number>`SUM(${accountLedger.amountDelta})` })
      .from(accountLedger)
      .where(eq(accountLedger.businessId, businessId))
      .groupBy(accountLedger.accountId),
    await books(ledgerAccounts.accountId),
  );
  await compare(
    "Party",
    await db
      .select({ key: ledgerEvents.partyId, v: sql<number>`SUM(${ledgerEvents.amountDelta})` })
      .from(ledgerEvents)
      .where(eq(ledgerEvents.businessId, businessId))
      .groupBy(ledgerEvents.partyId),
    await books(journalLines.partyId),
  );
  return problems;
}

/** Every ledger row of the shop not in the books yet, oldest first. */
async function unpostedRows(db: DbClient, businessId: string): Promise<Row[]> {
  const rows: Row[] = [];
  const read = async (kind: Row["kind"], table: typeof accountLedger | typeof ledgerEvents | typeof stockLedger) => {
    const t = table as typeof stockLedger; // the columns read here have the same names in all three
    const found = await db
      .select({
        id: t.id,
        refType: t.refType,
        refId: t.refId,
        createdAt: t.createdAt,
        amount: kind === "stock" ? stockLedger.valueDelta : (table as typeof accountLedger).amountDelta,
        adjustmentReason: kind === "stock" ? stockLedger.adjustmentReason : sql<null>`NULL`,
      })
      .from(t)
      .leftJoin(journalLines, eq(journalLines.sourceRowId, t.id))
      // Zero rows (goods of unknown cost) never become lines, so they'd look unposted forever.
      .where(
        and(
          eq(t.businessId, businessId),
          isNull(journalLines.id),
          ne(kind === "stock" ? stockLedger.valueDelta : (table as typeof accountLedger).amountDelta, 0),
        ),
      )
      .orderBy(asc(t.createdAt), asc(t.id));
    for (const r of found) rows.push({ ...r, kind, amount: Number(r.amount), adjustmentReason: r.adjustmentReason ?? null });
  };
  await read("cash", accountLedger);
  await read("khata", ledgerEvents);
  await read("stock", stockLedger);
  return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

/** The unposted rows, by document (refType + refId); each row is handed out once. */
class RowPool {
  private byRef = new Map<string, Row[]>();
  constructor(rows: Row[]) {
    for (const r of rows) {
      const key = this.key(r.refType, r.refId);
      this.byRef.set(key, [...(this.byRef.get(key) ?? []), r]);
    }
  }
  private key(refType: string | null, refId: string | null) {
    return `${refType ?? ""}|${refId ?? ""}`;
  }
  isEmpty() {
    return this.byRef.size === 0;
  }
  take(refType: string, refId: string | null): Row[] {
    const key = this.key(refType, refId);
    const rows = this.byRef.get(key) ?? [];
    this.byRef.delete(key);
    return rows;
  }
  /** Every document of one refType, each as its rows. */
  takeAll(refType: string | null): Row[][] {
    const groups: Row[][] = [];
    for (const [key, rows] of [...this.byRef]) {
      if (!key.startsWith(this.key(refType, ""))) continue;
      groups.push(rows);
      this.byRef.delete(key);
    }
    return groups;
  }
  /** Puts a row back, unposted. */
  keep(row: Row) {
    const key = this.key(row.refType, row.refId);
    this.byRef.set(key, [...(this.byRef.get(key) ?? []), row]);
  }
  /** The reversal rows that undo these rows. */
  takeReversals(rowIds: string[]): Row[] {
    return rowIds.flatMap((id) => this.take("reversal", id));
  }
  leftover() {
    const counts = new Map<string | null, number>();
    for (const rows of this.byRef.values()) {
      for (const r of rows) if (r.amount !== 0) counts.set(r.refType, (counts.get(r.refType) ?? 0) + 1);
    }
    return [...counts].map(([refType, rows]) => ({ refType, rows }));
  }
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups.values()];
}
