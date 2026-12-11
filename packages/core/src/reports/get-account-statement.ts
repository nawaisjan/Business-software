import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  accountLedger,
  cheques,
  ledgerEvents,
  parties,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  type DbClient,
} from "@business-suite/db";

/** What a statement row opens: a sale or purchase bill, a party's khata, or the Expenses / Shift page. */
export type AccountEntryOpens = "sale" | "purchase" | "party" | "expenses" | "shift";

export interface AccountEntrySource {
  opens: AccountEntryOpens;
  /** The sale, purchase or party to open (none for a page). */
  id: string | null;
  /** The document number and/or the party: "INV-12 · Ali", "Cheque 4471 · Mills". */
  label: string | null;
}

export interface AccountStatementRow {
  id: string;
  date: number;
  /** Written when the entry was made: "Sale payment received", "Moved to Meezan Bank". */
  reason: string;
  refType: string | null;
  /** True for the entry that undid an earlier one (void, edit, delete). */
  reversal: boolean;
  source: AccountEntrySource | null;
  amountDelta: number;
  runningBalance: number;
}

export interface AccountStatement {
  openingBalance: number;
  rows: AccountStatementRow[];
  closingBalance: number;
  totalIn: number;
  totalOut: number;
}

export interface GetAccountStatementInput {
  businessId: string;
  accountId: string;
  dateStart: number;
  dateEnd: number;
}

/**
 * One cash, bank or wallet account over a period (plans/research/cash-bank.md): the balance before
 * it, every entry oldest first with the balance after it, and the balance at the end. Each row
 * says where it came from, so the screen can open the sale, bill or khata behind it.
 */
export async function getAccountStatement(db: DbClient, input: GetAccountStatementInput): Promise<AccountStatement> {
  const { businessId, accountId, dateStart, dateEnd } = input;
  const mine = and(eq(accountLedger.businessId, businessId), eq(accountLedger.accountId, accountId));

  const [opening] = await db
    .select({ total: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
    .from(accountLedger)
    .where(and(mine, lt(accountLedger.createdAt, dateStart)));
  const openingBalance = Number(opening?.total ?? 0);

  const entries = await db
    .select({
      id: accountLedger.id,
      date: accountLedger.createdAt,
      reason: accountLedger.reason,
      refType: accountLedger.refType,
      refId: accountLedger.refId,
      amountDelta: accountLedger.amountDelta,
    })
    .from(accountLedger)
    .where(and(mine, gte(accountLedger.createdAt, dateStart), lt(accountLedger.createdAt, dateEnd)))
    // Same-time rows (a sale's payment and its change) keep a stable order on both databases.
    .orderBy(asc(accountLedger.createdAt), asc(accountLedger.id));

  const sources = await entrySources(db, businessId, entries);

  let runningBalance = openingBalance;
  let totalIn = 0;
  let totalOut = 0;
  const rows = entries.map(({ refId: _refId, ...entry }): AccountStatementRow => {
    runningBalance += entry.amountDelta;
    if (entry.amountDelta > 0) totalIn += entry.amountDelta;
    else totalOut -= entry.amountDelta;
    return { ...entry, reversal: entry.refType === "reversal", source: sources.get(entry.id) ?? null, runningBalance };
  });

  return { openingBalance, rows, closingBalance: runningBalance, totalIn, totalOut };
}

type Entry = { id: string; refType: string | null; refId: string | null };

/** Where each entry came from, looked up in a few batched queries (not one per row). */
export async function entrySources(db: DbClient, businessId: string, entries: Entry[]): Promise<Map<string, AccountEntrySource>> {
  // A reversal points at the account row it undid: show the original's source.
  const reversedIds = entries.filter((e) => e.refType === "reversal" && e.refId).map((e) => e.refId!);
  const originals = new Map(
    (
      await inIds(reversedIds, (ids) =>
        db
          .select({ id: accountLedger.id, refType: accountLedger.refType, refId: accountLedger.refId })
          .from(accountLedger)
          .where(and(eq(accountLedger.businessId, businessId), inArray(accountLedger.id, ids))),
      )
    ).map((o) => [o.id, o]),
  );
  const target = (e: Entry): Entry => (e.refType === "reversal" && e.refId ? (originals.get(e.refId) ?? e) : e);
  const idsOf = (type: string) => [
    ...new Set(entries.map(target).flatMap((e) => (e.refType === type && e.refId ? [e.refId] : []))),
  ];

  const named = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || null;

  const found = new Map<string, AccountEntrySource>(); // by "refType:refId"
  const add = (type: string, rows: { id: string; source: AccountEntrySource }[]) => {
    for (const r of rows) found.set(`${type}:${r.id}`, r.source);
  };

  add(
    "sale",
    (
      await inIds(idsOf("sale"), (ids) =>
        db
          .select({ id: sales.id, number: sales.invoiceNumber, party: parties.name })
          .from(sales)
          .leftJoin(parties, eq(parties.id, sales.partyId))
          .where(and(eq(sales.businessId, businessId), inArray(sales.id, ids))),
      )
    ).map((s) => ({ id: s.id, source: { opens: "sale", id: s.id, label: named(s.number, s.party) } })),
  );
  add(
    "purchase",
    (
      await inIds(idsOf("purchase"), (ids) =>
        db
          .select({ id: purchases.id, number: purchases.billNumber, party: parties.name })
          .from(purchases)
          .leftJoin(parties, eq(parties.id, purchases.partyId))
          .where(and(eq(purchases.businessId, businessId), inArray(purchases.id, ids))),
      )
    ).map((p) => ({ id: p.id, source: { opens: "purchase", id: p.id, label: named(p.number, p.party) } })),
  );
  add(
    "payment",
    (
      await inIds(idsOf("payment"), (ids) =>
        db
          .select({ id: ledgerEvents.id, partyId: ledgerEvents.partyId, party: parties.name })
          .from(ledgerEvents)
          .innerJoin(parties, eq(parties.id, ledgerEvents.partyId))
          .where(and(eq(ledgerEvents.businessId, businessId), inArray(ledgerEvents.id, ids))),
      )
    ).map((e) => ({ id: e.id, source: { opens: "party", id: e.partyId, label: e.party } })),
  );
  add(
    "cheque",
    (
      await inIds(idsOf("cheque"), (ids) =>
        db
          .select({ id: cheques.id, number: cheques.number, partyId: cheques.partyId, party: parties.name })
          .from(cheques)
          .innerJoin(parties, eq(parties.id, cheques.partyId))
          .where(and(eq(cheques.businessId, businessId), inArray(cheques.id, ids))),
      )
    ).map((c) => ({ id: c.id, source: { opens: "party", id: c.partyId, label: named(c.number, c.party) } })),
  );
  add(
    "sale_return",
    (
      await inIds(idsOf("sale_return"), (ids) =>
        db
          .select({ id: saleReturns.id, number: saleReturns.returnNumber, saleId: saleReturns.saleId, party: parties.name })
          .from(saleReturns)
          .leftJoin(parties, eq(parties.id, saleReturns.partyId))
          .where(and(eq(saleReturns.businessId, businessId), inArray(saleReturns.id, ids))),
      )
    ).map((r) => ({
      id: r.id,
      source: { opens: "sale", id: r.saleId, label: named(r.number, r.party) },
    })),
  );
  add(
    "purchase_return",
    (
      await inIds(idsOf("purchase_return"), (ids) =>
        db
          .select({
            id: purchaseReturns.id,
            number: purchaseReturns.returnNumber,
            purchaseId: purchaseReturns.purchaseId,
            party: parties.name,
          })
          .from(purchaseReturns)
          .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
          .where(and(eq(purchaseReturns.businessId, businessId), inArray(purchaseReturns.id, ids))),
      )
    ).map((r) => ({
      id: r.id,
      source: { opens: "purchase", id: r.purchaseId, label: named(r.number, r.party) },
    })),
  );

  const result = new Map<string, AccountEntrySource>();
  for (const e of entries) {
    const t = target(e);
    const page: AccountEntryOpens | null =
      t.refType === "expense" ? "expenses" : t.refType === "shift_open" || t.refType === "shift_close" ? "shift" : null;
    const source = page ? { opens: page, id: null, label: null } : found.get(`${t.refType}:${t.refId}`);
    // A bill that opens nothing (a return with no original bill) still shows its number.
    if (source && (source.id || source.label || page)) result.set(e.id, source);
  }
  return result;
}

/** Runs a lookup for a list of ids (none: no query), in chunks so a long period stays under SQL's limits. */
async function inIds<T>(ids: string[], query: (ids: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 500) out.push(...(await query(ids.slice(i, i + 500))));
  return out;
}
