import { and, desc, eq, gte, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  accountLedger,
  accounts,
  journalEntries,
  journalLines,
  ledgerEvents,
  moneyEntries,
  parties,
  purchases,
  sales,
  type DbClient,
} from "@business-suite/db";
import type { AccountType, MoneyEntryKind } from "@business-suite/types";
import { containsPattern, likeEscaped } from "../lib/sql";
import { entrySources, type AccountEntrySource } from "../reports/get-account-statement";
import { listMoneyBookSchema, type ListMoneyBookInput, type MoneyBookType } from "../validation/money-book.schema";

export interface MoneyBookRow {
  id: string;
  date: number;
  accountId: string;
  accountName: string;
  accountType: AccountType;
  reason: string;
  refType: string | null;
  /** True for the entry that undid an earlier one (void, edit, delete). */
  reversal: boolean;
  source: AccountEntrySource | null;
  /** A Money in / out entry (owner, loan, other income, correction): it can be voided from here. */
  moneyEntry: { id: string; kind: MoneyEntryKind; voided: boolean } | null;
  /** The money entry's category and note. */
  note: string | null;
  amountDelta: number;
}

export interface MoneyBook {
  rows: MoneyBookRow[];
  more: boolean;
  /** Over every row the filters match, not just this page. */
  totalIn: number;
  totalOut: number;
  /** Each account's change over the period (filters other than the dates left out): the cards' "this month". */
  changeByAccount: Record<string, number>;
}

const OWNER_KINDS: MoneyEntryKind[] = ["owner_in", "owner_out"];
const LOAN_KINDS: MoneyEntryKind[] = ["loan_taken", "loan_repaid"];
const REF_TYPES: Partial<Record<MoneyBookType, string[]>> = {
  sales: ["sale", "sale_return"],
  purchases: ["purchase", "purchase_return"],
  payments: ["payment", "cheque"],
  expenses: ["expense"],
  moved: ["transfer"],
};

/**
 * A branch's money moves: everything in its own cash drawer, and the moves in shared accounts
 * (banks, wallets) whose entry in the books is that branch's.
 */
function moneyOfBranch(branchId: string): SQL {
  const own = sql`SELECT ${accounts.id} FROM ${accounts} WHERE ${accounts.branchId} = ${branchId}`;
  const shared = sql`SELECT ${accounts.id} FROM ${accounts} WHERE ${accounts.branchId} IS NULL`;
  const booked = sql`SELECT ${journalLines.sourceRowId} FROM ${journalLines} INNER JOIN ${journalEntries} ON ${journalEntries.id} = ${journalLines.entryId} WHERE ${journalEntries.branchId} = ${branchId}`;
  return sql`(${accountLedger.accountId} IN (${own}) OR (${accountLedger.accountId} IN (${shared}) AND ${accountLedger.id} IN (${booked})))`;
}

/**
 * Cash & Bank → Money book (plans/research/cash-bank.md): every move of money in or out of every
 * account in the period, newest first, with what it came from. An undo row counts as the type of
 * what it undid (a voided sale's reversal is under Sales).
 */
export async function listMoneyBook(db: DbClient, businessId: string, raw: ListMoneyBookInput): Promise<MoneyBook> {
  const input = listMoneyBookSchema.parse(raw);
  const original = alias(accountLedger, "original");
  const refType = sql<string | null>`COALESCE(${original.refType}, ${accountLedger.refType})`;
  const refId = sql<string | null>`COALESCE(${original.refId}, ${accountLedger.refId})`;
  const inPeriod = [
    eq(accountLedger.businessId, businessId),
    gte(accountLedger.createdAt, input.start),
    lt(accountLedger.createdAt, input.end),
    ...(input.branchId ? [moneyOfBranch(input.branchId)] : []),
  ];

  const conditions: SQL[] = [...inPeriod];
  if (input.accountId) conditions.push(eq(accountLedger.accountId, input.accountId));
  if (input.accountTypes) {
    const ofTypes = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.businessId, businessId), inArray(accounts.type, input.accountTypes)));
    conditions.push(inArray(accountLedger.accountId, ofTypes));
  }
  if (input.type) conditions.push(typeCondition(input.type, refType));
  if (input.search) conditions.push(searchCondition(db, businessId, containsPattern(input.search), refId));

  // An undo row points at the account row it undid: it's classified (and searched) by that one.
  const undid = and(eq(accountLedger.refType, "reversal"), eq(original.id, accountLedger.refId));
  const moneyEntry = and(sql`${refType} = 'money_entry'`, eq(moneyEntries.id, refId));

  const found = await db
    .select({
      id: accountLedger.id,
      date: accountLedger.createdAt,
      accountId: accountLedger.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      reason: accountLedger.reason,
      ownRefType: accountLedger.refType,
      ownRefId: accountLedger.refId,
      amountDelta: accountLedger.amountDelta,
      moneyEntryId: moneyEntries.id,
      kind: moneyEntries.kind,
      voidedAt: moneyEntries.voidedAt,
      category: moneyEntries.category,
      note: moneyEntries.note,
    })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .leftJoin(original, undid)
    .leftJoin(moneyEntries, moneyEntry)
    .where(and(...conditions))
    // The id breaks ties, so pages never repeat or skip a row with the same time.
    .orderBy(desc(accountLedger.createdAt), desc(accountLedger.id))
    .limit(input.limit + 1)
    .offset(input.offset);

  const [totals] = await db
    .select({
      totalIn: sql<number>`COALESCE(SUM(CASE WHEN ${accountLedger.amountDelta} > 0 THEN ${accountLedger.amountDelta} END), 0)`,
      totalOut: sql<number>`COALESCE(SUM(CASE WHEN ${accountLedger.amountDelta} < 0 THEN -${accountLedger.amountDelta} END), 0)`,
    })
    .from(accountLedger)
    .leftJoin(original, undid)
    .leftJoin(moneyEntries, moneyEntry)
    .where(and(...conditions));

  const changes = await db
    .select({ accountId: accountLedger.accountId, change: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
    .from(accountLedger)
    .where(and(...inPeriod))
    .groupBy(accountLedger.accountId);

  const page = found.slice(0, input.limit);
  const sources = await entrySources(
    db,
    businessId,
    page.map((r) => ({ id: r.id, refType: r.ownRefType, refId: r.ownRefId })),
  );
  return {
    rows: page.map((r): MoneyBookRow => ({
      id: r.id,
      date: r.date,
      accountId: r.accountId,
      accountName: r.accountName,
      accountType: r.accountType,
      reason: r.reason,
      refType: r.ownRefType,
      reversal: r.ownRefType === "reversal",
      source: sources.get(r.id) ?? null,
      moneyEntry: r.moneyEntryId && r.kind ? { id: r.moneyEntryId, kind: r.kind, voided: r.voidedAt != null } : null,
      note: [r.category, r.note].filter(Boolean).join(" · ") || null,
      amountDelta: r.amountDelta,
    })),
    more: found.length > input.limit,
    totalIn: Number(totals?.totalIn ?? 0),
    totalOut: Number(totals?.totalOut ?? 0),
    changeByAccount: Object.fromEntries(changes.map((c) => [c.accountId, Number(c.change)])),
  };
}

function typeCondition(type: MoneyBookType, refType: SQL<string | null>): SQL {
  const refTypes = REF_TYPES[type];
  if (refTypes) return inArray(refType, refTypes);
  if (type === "owner") return inArray(moneyEntries.kind, OWNER_KINDS);
  if (type === "loans") return inArray(moneyEntries.kind, LOAN_KINDS);
  // Other: starting balances, shift counts, other income, corrections.
  const listed = Object.values(REF_TYPES).flat();
  return or(
    sql`${refType} IS NULL`,
    and(
      sql`${refType} NOT IN (${sql.join(
        listed.map((t) => sql`${t}`),
        sql`, `,
      )})`,
      sql`${refType} <> 'money_entry'`,
    ),
    and(
      isNotNull(moneyEntries.kind),
      sql`${moneyEntries.kind} NOT IN (${sql.join(
        [...OWNER_KINDS, ...LOAN_KINDS].map((k) => sql`${k}`),
        sql`, `,
      )})`,
    ),
  )!;
}

/** What it was, a sale or purchase bill number, or the party on a bill or payment. */
function searchCondition(db: DbClient, businessId: string, pattern: string, refId: SQL<string | null>): SQL {
  const partyIds = db
    .select({ id: parties.id })
    .from(parties)
    .where(and(eq(parties.businessId, businessId), likeEscaped(parties.name, pattern)));
  return or(
    likeEscaped(accountLedger.reason, pattern),
    likeEscaped(moneyEntries.note, pattern),
    likeEscaped(moneyEntries.category, pattern),
    inArray(
      refId,
      db
        .select({ id: sales.id })
        .from(sales)
        .where(
          and(eq(sales.businessId, businessId), or(likeEscaped(sales.invoiceNumber, pattern), inArray(sales.partyId, partyIds))),
        ),
    ),
    inArray(
      refId,
      db
        .select({ id: purchases.id })
        .from(purchases)
        .where(
          and(
            eq(purchases.businessId, businessId),
            or(likeEscaped(purchases.billNumber, pattern), inArray(purchases.partyId, partyIds)),
          ),
        ),
    ),
    inArray(
      refId,
      db
        .select({ id: ledgerEvents.id })
        .from(ledgerEvents)
        .where(and(eq(ledgerEvents.businessId, businessId), inArray(ledgerEvents.partyId, partyIds))),
    ),
  )!;
}
