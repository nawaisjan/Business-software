import { and, asc, eq, inArray, isNotNull, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  accountLedger,
  accounts,
  expenses,
  journalEntries,
  journalLines,
  ledgerEvents,
  moneyEntries,
  parties,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  stockLedger,
  stockTransfers,
  warehouses,
  type DbClient,
  type JournalEntry,
} from "@business-suite/db";
import { formatMoney, now } from "@business-suite/types";
import { insertRow } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { ledgerAccountFor, type LedgerAccountTarget } from "./chart";
import { assertBooksOpen } from "./month-lock";

export interface JournalLineInput {
  account: LedgerAccountTarget;
  /** Paisa: + debit, − credit. Zero lines are left out. */
  amount: number;
  partyId?: string | null;
  /** The stock, khata or cash/bank ledger row this line posts. */
  sourceRowId?: string | null;
}

export type LedgerRowsRef = { refType: string; refIds: string[] } | { rowIds: string[] };

export interface PostJournalInput {
  businessId: string;
  /** The document's date: the period the entry counts in. */
  date: number;
  refType: string;
  refId?: string | null;
  reversesId?: string | null;
  memo?: string | null;
  createdBy?: string | null;
  /** Ledger rows written for this event (by refType and refIds, or by their own ids) that aren't in the books yet. */
  fromLedgers?: LedgerRowsRef[];
  /** The other side: sales, tax, cost of goods, expenses… */
  lines?: JournalLineInput[];
  /** Whatever the lines leave over goes here (an opening balance, a stock adjustment). */
  balanceTo?: LedgerAccountTarget;
  /** Posted from history (step 3): ids fixed by the rows posted, so tills rebuilding the same history agree. */
  history?: boolean;
  /** A fixed id for an entry every till makes the same way (an undo, a one-time fix), so sync merges it instead of doubling it. */
  fixedKey?: string;
  /** The branch it belongs to, when the caller knows better than the document and rows (see entryBranch). */
  branchId?: string | null;
}

/** Documents that carry their own branch, by the refType their entries use. */
const DOCUMENTS = {
  sale: sales,
  sale_payment: sales,
  purchase: purchases,
  sale_return: saleReturns,
  purchase_return: purchaseReturns,
  expense: expenses,
  money_entry: moneyEntries,
} as const;

/**
 * Which branch an entry counts for (plans/research/branches.md, B4): what the caller says; a mirror
 * entry, the entry it undoes; else its document's branch; else the branch of the stock place it
 * moved (stock written off on a transfer: the sending branch), then of the cash drawer; else none (the whole business: banks, khata, entries by hand).
 * The migration that added the column filled old entries by the same rules.
 */
async function entryBranch(db: DbClient, input: PostJournalInput, rowIds: string[]): Promise<string | null> {
  if (input.branchId !== undefined) return input.branchId;
  if (input.reversesId) {
    const [undone] = await db
      .select({ branchId: journalEntries.branchId })
      .from(journalEntries)
      .where(eq(journalEntries.id, input.reversesId));
    return undone?.branchId ?? null;
  }
  const doc = DOCUMENTS[input.refType as keyof typeof DOCUMENTS] as typeof sales | undefined;
  if (doc && input.refId) {
    const [row] = await db.select({ branchId: doc.branchId }).from(doc).where(eq(doc.id, input.refId));
    return row?.branchId ?? null;
  }
  if (!rowIds.length) return null;
  const [place] = await db
    .select({ branchId: warehouses.branchId })
    .from(stockLedger)
    .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
    .where(and(inArray(stockLedger.id, rowIds), isNotNull(warehouses.branchId)))
    .limit(1);
  if (place) return place.branchId;
  // Written off on the way (the transit place has no branch): the sending branch's loss.
  const [sent] = await db
    .select({ branchId: stockTransfers.fromBranchId })
    .from(stockLedger)
    .innerJoin(stockTransfers, eq(stockTransfers.id, stockLedger.refId))
    .where(and(inArray(stockLedger.id, rowIds), eq(stockLedger.refType, "stock_transfer")))
    .limit(1);
  if (sent) return sent.branchId;
  const [drawer] = await db
    .select({ branchId: accounts.branchId })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .where(and(inArray(accountLedger.id, rowIds), isNotNull(accounts.branchId)))
    .limit(1);
  return drawer?.branchId ?? null;
}

/** The entry for a starting balance (party, cash/bank account, opening stock): the other side is the owner's starting money. */
export function postOpeningBalance(db: DbClient, input: { businessId: string; refType: string; refId: string; date?: number }) {
  return postJournal(db, {
    businessId: input.businessId,
    date: input.date ?? now(),
    refType: input.refType,
    refId: input.refId,
    fromLedgers: [{ refType: input.refType, refIds: [input.refId] }],
    balanceTo: "opening_balance_equity",
  });
}

/**
 * Writes one balanced entry in the books (plans/research/accounting.md, step 2), inside the
 * caller's transaction. Every ledger row it picks up becomes a line linked to that row, so a
 * row is never posted twice. Refuses an entry whose lines don't add up to zero. Returns null
 * when there is nothing to post.
 */
export async function postJournal(db: DbClient, input: PostJournalInput): Promise<JournalEntry | null> {
  const lines = [...(await unpostedLedgerLines(db, input.businessId, input.fromLedgers ?? [])), ...(input.lines ?? [])];
  if (input.balanceTo) lines.push({ account: input.balanceTo, amount: -lines.reduce((sum, l) => sum + l.amount, 0) });
  const off = lines.reduce((sum, l) => sum + l.amount, 0);
  const posted = lines.filter((l) => l.amount !== 0);
  if (!posted.length) return null;
  // History already happened; everything else must be dated in an open month.
  if (!input.history) await assertBooksOpen(db, input.businessId, input.date);
  if (off !== 0)
    throw new Error(
      `The books don't balance for this ${input.refType.replace(/_/g, " ")} (off by ${formatMoney(Math.abs(off))}). Nothing was saved.`,
    );

  const firstRow = posted.flatMap((l) => (l.sourceRowId ? [l.sourceRowId] : [])).sort()[0];
  const entryId = input.history
    ? fixedId("journal-history", input.businessId, `${input.refType}:${firstRow ?? input.refId}`)
    : input.fixedKey
      ? fixedId("journal-fix", input.businessId, input.fixedKey)
      : undefined;
  const entry = await insertRow(db, journalEntries, {
    id: entryId,
    businessId: input.businessId,
    date: input.date,
    refType: input.refType,
    refId: input.refId ?? null,
    reversesId: input.reversesId ?? null,
    memo: input.memo ?? null,
    createdBy: input.createdBy ?? null,
    branchId: await entryBranch(
      db,
      input,
      posted.flatMap((l) => (l.sourceRowId ? [l.sourceRowId] : [])),
    ),
  });
  for (const [position, line] of posted.entries()) {
    await insertRow(db, journalLines, {
      // By the row it posts where there is one: two tills can list the same rows in another order.
      id: entryId && fixedId("journal-history-line", entryId, (!input.history && line.sourceRowId) || String(position)),
      businessId: input.businessId,
      entryId: entry.id,
      position,
      date: input.date,
      ledgerAccountId: await ledgerAccountFor(db, input.businessId, line.account),
      partyId: line.partyId ?? null,
      amount: line.amount,
      sourceRowId: line.sourceRowId ?? null,
    });
  }
  return entry;
}

/** Cash/bank rows → that account; khata rows → receivable (payable for suppliers); stock value → stock. */
async function unpostedLedgerLines(db: DbClient, businessId: string, refs: LedgerRowsRef[]): Promise<JournalLineInput[]> {
  const lines: JournalLineInput[] = [];
  for (const ref of refs) {
    const ids = "rowIds" in ref ? ref.rowIds : ref.refIds;
    if (!ids.length) continue;
    const match = (t: typeof accountLedger | typeof ledgerEvents | typeof stockLedger) =>
      "rowIds" in ref ? inArray(t.id, ids) : and(eq(t.refType, ref.refType), inArray(t.refId, ids));
    const cash = await db
      .select({ id: accountLedger.id, accountId: accountLedger.accountId, amount: accountLedger.amountDelta })
      .from(accountLedger)
      .leftJoin(journalLines, eq(journalLines.sourceRowId, accountLedger.id))
      .where(and(eq(accountLedger.businessId, businessId), match(accountLedger), isNull(journalLines.id)))
      .orderBy(asc(accountLedger.createdAt), asc(accountLedger.id));
    for (const r of cash) lines.push({ account: { cashBankAccountId: r.accountId }, amount: r.amount, sourceRowId: r.id });

    const khata = await db
      .select({ id: ledgerEvents.id, partyId: ledgerEvents.partyId, partyType: parties.type, amount: ledgerEvents.amountDelta })
      .from(ledgerEvents)
      .innerJoin(parties, eq(parties.id, ledgerEvents.partyId))
      .leftJoin(journalLines, eq(journalLines.sourceRowId, ledgerEvents.id))
      .where(and(eq(ledgerEvents.businessId, businessId), match(ledgerEvents), isNull(journalLines.id)))
      .orderBy(asc(ledgerEvents.createdAt), asc(ledgerEvents.id));
    for (const r of khata) {
      lines.push({
        account: r.partyType === "supplier" ? "payable" : "receivable",
        amount: r.amount,
        partyId: r.partyId,
        sourceRowId: r.id,
      });
    }

    const stock = await db
      .select({ id: stockLedger.id, amount: stockLedger.valueDelta })
      .from(stockLedger)
      .leftJoin(journalLines, eq(journalLines.sourceRowId, stockLedger.id))
      .where(and(eq(stockLedger.businessId, businessId), match(stockLedger), isNull(journalLines.id)))
      .orderBy(asc(stockLedger.createdAt), asc(stockLedger.id));
    for (const r of stock) lines.push({ account: "inventory", amount: r.amount, sourceRowId: r.id });
  }
  return lines;
}

/**
 * When the books undid a deleted document (SQL, for reports that count documents rather than
 * journal lines): its mirror entry's date. Deletes are dated like the document (so it never
 * counts); those made before 2026-12-13 sit on the day of the delete. Null while it stands.
 */
export const booksUndoneOn = (doc: { id: AnyColumn; voidedAt: AnyColumn }): SQL<number | null> =>
  sql<
    number | null
  >`CASE WHEN ${doc.voidedAt} IS NULL THEN NULL ELSE COALESCE((SELECT MIN(${journalEntries.date}) FROM ${journalEntries} WHERE ${journalEntries.refType} = 'reversal' AND ${journalEntries.refId} = ${doc.id}), ${doc.voidedAt}) END`.mapWith(
    Number,
  );

/**
 * Undoes a document's entries in the books (void, edit, delete): one mirror entry per entry
 * not undone yet. Lines that posted a ledger row take that row's reversal row (the caller
 * writes those first); the other lines are negated.
 *
 * `date`: a time for something that really happened later (a bounced cheque, undoing a manual
 * entry), or "original" for a delete or edit: each mirror takes its entry's own date, so the
 * document leaves every report as if it never was (deletes are refused in a closed month).
 */
export async function reverseJournal(
  db: DbClient,
  input: {
    businessId: string;
    date: number | "original";
    refTypes: string[];
    refId: string;
    /** Only the entries that posted one of these ledger rows (one clearing of a cheque, not the others). */
    rowIds?: string[];
    createdBy?: string | null;
    history?: boolean;
  },
): Promise<void> {
  const mirrors = alias(journalEntries, "mirrors");
  const entries = await db
    .select({ id: journalEntries.id, date: journalEntries.date })
    .from(journalEntries)
    .leftJoin(mirrors, eq(mirrors.reversesId, journalEntries.id))
    .where(
      and(
        eq(journalEntries.businessId, input.businessId),
        inArray(journalEntries.refType, input.refTypes),
        eq(journalEntries.refId, input.refId),
        isNull(mirrors.id),
      ),
    )
    .orderBy(asc(journalEntries.createdAt), asc(journalEntries.id));
  for (const entry of entries) {
    const lines = await db
      .select()
      .from(journalLines)
      .where(eq(journalLines.entryId, entry.id))
      .orderBy(asc(journalLines.position));
    if (input.rowIds && !lines.some((l) => l.sourceRowId && input.rowIds!.includes(l.sourceRowId))) continue;
    await postJournal(db, {
      businessId: input.businessId,
      date: input.date === "original" ? entry.date : input.date,
      refType: "reversal",
      refId: input.refId,
      reversesId: entry.id,
      createdBy: input.createdBy,
      history: input.history,
      fixedKey: `undo:${entry.id}`,
      fromLedgers: [{ refType: "reversal", refIds: lines.flatMap((l) => (l.sourceRowId ? [l.sourceRowId] : [])) }],
      lines: lines
        .filter((l) => !l.sourceRowId)
        .map((l) => ({ account: { ledgerAccountId: l.ledgerAccountId }, amount: -l.amount, partyId: l.partyId })),
    });
  }
}
