import { and, eq, gte, inArray, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  journalEntries,
  journalLines,
  ledgerAccounts,
  manualJournals,
  moneyEntries,
  parties,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  type DbClient,
  type LedgerAccount,
} from "@business-suite/db";
import type { LedgerAccountRole, MoneyEntryKind } from "@business-suite/types";

/** A report column: from `start` to `end`, both inclusive (Unix ms). */
export interface Period {
  start: number;
  end: number;
}

/** A balance sheet column: balances at the end of `asOf`; `yearStart` is the financial year it falls in. */
export interface AsOf {
  asOf: number;
  yearStart: number;
}

export interface StatementRow {
  /** The ledger account behind the row (tap to see its entries); none on worked-out rows. */
  ledgerAccountId?: string;
  /** Worked-out rows: "earlierProfit" | "yearProfit"; accounts: their name. */
  key: string;
  name: string;
  /** Paisa, one per column, shown with the sign the report reads in (income and what you owe as +). */
  amounts: number[];
}

export interface StatementSection {
  rows: StatementRow[];
  totals: number[];
}

export interface ProfitAndLoss {
  sales: StatementSection;
  cogs: StatementSection;
  grossProfit: number[];
  costs: StatementSection;
  otherIncome: StatementSection;
  profit: number[];
}

export interface BalanceSheet {
  own: StatementSection;
  owe: StatementSection;
  owner: StatementSection;
  /** Own − (owe + owner's share), per column: 0 when the books balance. */
  difference: number[];
}

/** Where cash came from or went, in the order the report shows them. */
export const CASH_FLOW_CATEGORIES = [
  "customers",
  "suppliers",
  "costs",
  "otherIncome",
  "counted",
  "owner",
  "loans",
  "starting",
  "other",
] as const;
export type CashFlowCategory = (typeof CASH_FLOW_CATEGORIES)[number];

export interface CashFlowStatement {
  opening: number[];
  categories: { key: CashFlowCategory; amounts: number[] }[];
  closing: number[];
}

export const MAX_COLUMNS = 24;

/** Refuses a bad list of columns (it comes from the screen, over IPC or HTTP). */
function checkColumns(columns: unknown[], valid: (c: never) => boolean) {
  if (!Array.isArray(columns) || columns.length < 1 || columns.length > MAX_COLUMNS)
    throw new Error(`Choose between 1 and ${MAX_COLUMNS} columns.`);
  if (!columns.every((c) => typeof c === "object" && c !== null && valid(c as never)))
    throw new Error("That period isn't valid.");
}
export const isTime = (v: unknown) => Number.isSafeInteger(v);
/** Refuses a bad list of periods (1 to MAX_COLUMNS, each start ≤ end). */
export const checkPeriods = (periods: Period[]) => checkColumns(periods, validPeriod);
const validPeriod = (p: Period) => isTime(p.start) && isTime(p.end) && p.start <= p.end;
const validAsOf = (c: AsOf) => isTime(c.asOf) && isTime(c.yearStart) && c.yearStart <= c.asOf;

/** SUM of line amounts per account, one column per condition. */
async function sumsByAccount(db: DbClient, businessId: string, columns: SQL[], where?: SQL) {
  const selected: Record<string, SQL.Aliased<number>> = {};
  columns.forEach(
    (cond, i) =>
      (selected[`c${i}`] = sql<number>`COALESCE(SUM(CASE WHEN ${cond} THEN ${journalLines.amount} ELSE 0 END), 0)`.as(`c${i}`)),
  );
  const rows = await db
    .select({
      id: ledgerAccounts.id,
      name: ledgerAccounts.name,
      type: ledgerAccounts.type,
      role: ledgerAccounts.role,
      ...selected,
    })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(and(eq(journalLines.businessId, businessId), where))
    .groupBy(ledgerAccounts.id, ledgerAccounts.name, ledgerAccounts.type, ledgerAccounts.role);
  return rows.map((r) => {
    const row = r as unknown as { id: string; name: string; type: LedgerAccount["type"]; role: LedgerAccountRole } & Record<
      string,
      number
    >;
    return { ...row, amounts: columns.map((_, i) => Number(row[`c${i}`])) };
  });
}

type AccountSums = Awaited<ReturnType<typeof sumsByAccount>>;

/** Rows for the accounts that pass `pick`, read with `sign`; all-zero rows left out; biggest first. */
function section(
  accounts: AccountSums,
  pick: (a: AccountSums[number]) => boolean,
  sign: 1 | -1,
  columns: number,
): StatementSection {
  const rows = accounts
    .filter(pick)
    .map((a) => ({ ledgerAccountId: a.id, key: a.id, name: a.name, amounts: a.amounts.map((v) => sign * v || 0) }))
    .filter((r) => r.amounts.some((v) => v !== 0))
    .sort((a, b) => b.amounts[0]! - a.amounts[0]! || a.name.localeCompare(b.name));
  return { rows, totals: total(rows, columns) };
}

const total = (rows: { amounts: number[] }[], columns: number) =>
  Array.from({ length: columns }, (_, i) => rows.reduce((s, r) => s + r.amounts[i]!, 0));
const combine = (columns: number, ...parts: [number[], 1 | -1][]) =>
  Array.from({ length: columns }, (_, i) => parts.reduce((s, [values, sign]) => s + sign * values[i]!, 0));
const between = (p: Period) => and(gte(journalLines.date, p.start), lte(journalLines.date, p.end))!;

/** Only one branch's entries (plans/research/branches.md, B4); none given = the whole business. */
export function ofBranch(branchId?: string | null): SQL | undefined {
  if (!branchId) return undefined;
  return sql`${journalLines.entryId} IN (SELECT ${journalEntries.id} FROM ${journalEntries} WHERE ${journalEntries.branchId} = ${branchId})`;
}

/** Most bars a chart of sales can have (a month of days). */
export const MAX_CHART_BARS = 31;

/** Money you made for each bar of Home's charts (sales, profit, running costs; up to a month of days). */
export async function getProfitAndLossByBar(
  db: DbClient,
  businessId: string,
  bars: Period[],
  branchId?: string | null,
): Promise<ProfitAndLoss> {
  if (!Array.isArray(bars) || bars.length < 1 || bars.length > MAX_CHART_BARS || !bars.every(validPeriod))
    throw new Error("That chart can't be drawn.");
  return profitAndLoss(db, businessId, bars, branchId);
}

/** Money you made (Profit & Loss) for each period, from the books; for one branch when given. */
export async function getProfitAndLoss(
  db: DbClient,
  businessId: string,
  periods: Period[],
  branchId?: string | null,
): Promise<ProfitAndLoss> {
  checkColumns(periods, validPeriod);
  return profitAndLoss(db, businessId, periods, branchId);
}

async function profitAndLoss(
  db: DbClient,
  businessId: string,
  periods: Period[],
  branchId?: string | null,
): Promise<ProfitAndLoss> {
  const n = periods.length;
  const accounts = (await sumsByAccount(db, businessId, periods.map(between), ofBranch(branchId))).filter(
    (a) => a.type === "income" || a.type === "expense",
  );
  const salesSection = section(accounts, (a) => a.role === "sales", -1, n);
  const cogs = section(accounts, (a) => a.role === "cogs", 1, n);
  const costs = section(accounts, (a) => a.type === "expense" && a.role !== "cogs", 1, n);
  const otherIncome = section(accounts, (a) => a.type === "income" && a.role !== "sales", -1, n);
  const grossProfit = combine(n, [salesSection.totals, 1], [cogs.totals, -1]);
  return {
    sales: salesSection,
    cogs,
    grossProfit,
    costs,
    otherIncome,
    profit: combine(n, [grossProfit, 1], [costs.totals, -1], [otherIncome.totals, 1]),
  };
}

/**
 * What you own and owe (Balance Sheet) at the end of each day given. The year's profit and the
 * profit of earlier years are worked out from income and expenses, so there is no year-end closing.
 */
export async function getBalanceSheet(db: DbClient, businessId: string, columns: AsOf[]): Promise<BalanceSheet> {
  checkColumns(columns, validAsOf);
  const n = columns.length;
  const upTo = columns.map((c) => lte(journalLines.date, c.asOf)!);
  const before = columns.map((c) => sql`${journalLines.date} < ${c.yearStart}`);
  const thisYear = columns.map((c) => between({ start: c.yearStart, end: c.asOf }));
  const accounts = await sumsByAccount(db, businessId, [...upTo, ...before, ...thisYear]);
  const at = (offset: number) => accounts.map((a) => ({ ...a, amounts: a.amounts.slice(offset, offset + n) }));
  const balances = at(0);
  const own = section(balances, (a) => a.type === "asset", 1, n);
  const owe = section(balances, (a) => a.type === "liability", -1, n);
  const equity = section(balances, (a) => a.type === "equity", -1, n);
  const profitOf = (list: AccountSums) =>
    combine(n, ...list.filter((a) => a.type === "income" || a.type === "expense").map((a) => [a.amounts, -1] as [number[], -1]));
  const profitRows: StatementRow[] = [
    { key: "earlierProfit", name: "Profit from earlier years", amounts: profitOf(at(n)) },
    { key: "yearProfit", name: "Profit this year", amounts: profitOf(at(2 * n)) },
  ];
  const ownerRows = [...equity.rows, ...profitRows.filter((r) => r.amounts.some((v) => v !== 0))];
  const owner = { rows: ownerRows, totals: total(ownerRows, n) };
  return { own, owe, owner, difference: combine(n, [own.totals, 1], [owe.totals, -1], [owner.totals, -1]) };
}

/** Which way cash went, from the other accounts in its entry (first match wins). */
const CATEGORY_BY_ROLE: [CashFlowCategory, LedgerAccountRole[]][] = [
  ["starting", ["opening_balance_equity"]],
  ["loans", ["loan"]],
  ["owner", ["owner_capital", "drawings"]],
  ["customers", ["receivable", "sales", "customer_credit", "discount_allowed", "tax_payable", "advance_tax_payable"]],
  ["suppliers", ["payable", "inventory", "input_tax", "discount_received"]],
  ["otherIncome", ["other_income"]],
  ["counted", ["cash_over_short"]],
  ["costs", ["expense", "bank_charges", "cogs", "stock_loss", "round_off"]],
];

function categoryOf(roles: Set<string>): CashFlowCategory | null {
  if (![...roles].some((r) => r !== "cash_bank")) return null; // money moved between the shop's own accounts
  return CATEGORY_BY_ROLE.find(([, list]) => list.some((r) => roles.has(r)))?.[0] ?? "other";
}

/** Each cash/bank line in the range with the category of its entry. */
async function cashLines(db: DbClient, businessId: string, range: Period) {
  const cashOnly = and(eq(journalLines.businessId, businessId), eq(ledgerAccounts.role, "cash_bank"), between(range));
  const lines = await db
    .select({
      id: journalLines.id,
      entryId: journalLines.entryId,
      date: journalLines.date,
      amount: journalLines.amount,
      ledgerAccountId: journalLines.ledgerAccountId,
    })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(cashOnly);
  const roles = new Map<string, Set<string>>();
  const entryIds = [...new Set(lines.map((l) => l.entryId))];
  for (let i = 0; i < entryIds.length; i += 500) {
    const chunk = entryIds.slice(i, i + 500);
    for (const r of await db
      .selectDistinct({ entryId: journalLines.entryId, role: ledgerAccounts.role })
      .from(journalLines)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
      .where(inArray(journalLines.entryId, chunk))) {
      if (r.role) (roles.get(r.entryId) ?? roles.set(r.entryId, new Set()).get(r.entryId)!).add(r.role);
    }
  }
  return lines.map((l) => ({ ...l, category: categoryOf(roles.get(l.entryId) ?? new Set()) }));
}

/** Where cash came from and went (cash flow statement, direct method) for each period. */
export async function getCashFlowStatement(db: DbClient, businessId: string, periods: Period[]): Promise<CashFlowStatement> {
  checkColumns(periods, validPeriod);
  const range = { start: Math.min(...periods.map((p) => p.start)), end: Math.max(...periods.map((p) => p.end)) };
  const lines = await cashLines(db, businessId, range);
  const cashTotals = (
    await sumsByAccount(
      db,
      businessId,
      periods.flatMap((p) => [sql`${journalLines.date} < ${p.start}`, lte(journalLines.date, p.end)!]),
    )
  ).filter((a) => a.role === "cash_bank");
  const opening = periods.map((_, i) => cashTotals.reduce((s, a) => s + a.amounts[2 * i]!, 0));
  const closing = periods.map((_, i) => cashTotals.reduce((s, a) => s + a.amounts[2 * i + 1]!, 0));
  const categories = CASH_FLOW_CATEGORIES.map((key) => ({
    key,
    amounts: periods.map((p) =>
      lines.filter((l) => l.category === key && l.date >= p.start && l.date <= p.end).reduce((s, l) => s + l.amount, 0),
    ),
  })).filter((c) => c.amounts.some((v) => v !== 0));
  return { opening, categories, closing };
}

export interface BooksLine {
  id: string;
  date: number;
  refType: string;
  refId: string | null;
  /** The document's number when it has one (bill, invoice, return). */
  number: string | null;
  partyName: string | null;
  memo: string | null;
  /** A money entry's kind ("loan_taken", "owner_in"…), so it reads as more than "money in or out". */
  kind: MoneyEntryKind | null;
  /** Paisa as the books hold it (+ debit, − credit); the screen flips it to match the report. */
  amount: number;
}

export type BooksLinesQuery = (
  { ledgerAccountIds: string[]; start?: number; end: number } | { cashCategory: CashFlowCategory; start: number; end: number }
) & {
  /** Only one branch's entries (Money you made for a branch opens its own lines). */
  branchId?: string;
};

export const BOOKS_LINES_LIMIT = 1000;

/** What's behind a figure: its journal lines, newest first (at most BOOKS_LINES_LIMIT), with document numbers and party. */
export async function getBooksLines(
  db: DbClient,
  businessId: string,
  query: BooksLinesQuery,
): Promise<{ lines: BooksLine[]; more: boolean }> {
  const okRange = isTime(query.end) && (query.start == null || (isTime(query.start) && query.start <= query.end));
  const okTarget =
    "cashCategory" in query
      ? CASH_FLOW_CATEGORIES.includes(query.cashCategory) && query.start != null
      : Array.isArray(query.ledgerAccountIds) && query.ledgerAccountIds.every((id) => typeof id === "string");
  if (!okRange || !okTarget) throw new Error("That figure can't be opened.");
  let picked: { id: string; entryId: string; date: number; amount: number }[];
  if ("cashCategory" in query) {
    picked = (await cashLines(db, businessId, { start: query.start, end: query.end })).filter(
      (l) => l.category === query.cashCategory,
    );
  } else {
    if (!query.ledgerAccountIds.length) return { lines: [], more: false };
    picked = await db
      .select({ id: journalLines.id, entryId: journalLines.entryId, date: journalLines.date, amount: journalLines.amount })
      .from(journalLines)
      .where(
        and(
          eq(journalLines.businessId, businessId),
          inArray(journalLines.ledgerAccountId, query.ledgerAccountIds),
          ofBranch(query.branchId),
          query.start == null ? undefined : gte(journalLines.date, query.start),
          lte(journalLines.date, query.end),
        ),
      );
  }
  picked.sort((a, b) => b.date - a.date || b.id.localeCompare(a.id));
  const more = picked.length > BOOKS_LINES_LIMIT;
  picked = picked.slice(0, BOOKS_LINES_LIMIT);
  const described = await describeEntries(db, businessId, [...new Set(picked.map((l) => l.entryId))]);
  return {
    more,
    lines: picked.map((l) => {
      const e = described.get(l.entryId)!;
      return {
        id: l.id,
        date: l.date,
        refType: e.refType,
        refId: e.refId,
        number: e.number,
        partyName: e.partyName,
        memo: e.memo,
        kind: e.kind,
        amount: l.amount,
      };
    }),
  };
}

export interface EntryDescription {
  refType: string;
  refId: string | null;
  /** An undo: what it undoes ("sale", "expense"…). */
  undoes: string | null;
  /** The document's number (an undo shows the undone document's). */
  number: string | null;
  partyName: string | null;
  /** The entry's memo, or else the money entry's note. */
  memo: string | null;
  /** For a money entry (or its undo): its kind. */
  kind: MoneyEntryKind | null;
}

/** What each journal entry is about: its document, number, party and, for a money entry, its kind. */
export async function describeEntries(
  db: DbClient,
  businessId: string,
  entryIds: string[],
): Promise<Map<string, EntryDescription>> {
  const undone = alias(journalEntries, "undone");
  const entries = new Map<string, EntryDescription>();
  for (let i = 0; i < entryIds.length; i += 500) {
    const chunk = entryIds.slice(i, i + 500);
    for (const e of await db
      .select({
        id: journalEntries.id,
        refType: journalEntries.refType,
        refId: journalEntries.refId,
        memo: journalEntries.memo,
        undoes: undone.refType,
      })
      .from(journalEntries)
      .leftJoin(undone, eq(undone.id, journalEntries.reversesId))
      .where(inArray(journalEntries.id, chunk)))
      entries.set(e.id, {
        refType: e.refType,
        refId: e.refId,
        undoes: e.undoes,
        memo: e.memo,
        number: null,
        partyName: null,
        kind: null,
      });
    for (const p of await db
      .select({ entryId: journalLines.entryId, name: parties.name })
      .from(journalLines)
      .innerJoin(parties, eq(parties.id, journalLines.partyId))
      .where(and(inArray(journalLines.entryId, chunk), isNotNull(journalLines.partyId))))
      entries.get(p.entryId)!.partyName = p.name;
  }
  const numbers = await documentNumbers(
    db,
    businessId,
    [...entries.values()].map((e) => ({ refType: e.undoes ?? e.refType, refId: e.refId })),
  );
  for (const e of entries.values()) e.number = (e.refId && numbers.get(e.refId)) ?? null;
  const moneyIds = [
    ...new Set([...entries.values()].filter((e) => e.refId && (e.undoes ?? e.refType) === "money_entry").map((e) => e.refId!)),
  ];
  const money = new Map<string, { kind: MoneyEntryKind; note: string | null }>();
  for (let i = 0; i < moneyIds.length; i += 500)
    for (const m of await db
      .select({ id: moneyEntries.id, kind: moneyEntries.kind, note: moneyEntries.note })
      .from(moneyEntries)
      .where(and(eq(moneyEntries.businessId, businessId), inArray(moneyEntries.id, moneyIds.slice(i, i + 500)))))
      money.set(m.id, m);
  for (const e of entries.values()) {
    const m = e.refId ? money.get(e.refId) : undefined;
    if (!m) continue;
    e.kind = m.kind;
    e.memo ??= m.note;
  }
  return entries;
}

/** Bill, invoice and return numbers for the documents the entries point at. */
async function documentNumbers(
  db: DbClient,
  businessId: string,
  entries: { refType: string; refId: string | null }[],
): Promise<Map<string, string>> {
  const ids = (types: string[]) => [...new Set(entries.filter((e) => e.refId && types.includes(e.refType)).map((e) => e.refId!))];
  const out = new Map<string, string>();
  const load = async (list: string[], fetch: (chunk: string[]) => Promise<{ id: string; number: string | null }[]>) => {
    for (let i = 0; i < list.length; i += 500)
      for (const r of await fetch(list.slice(i, i + 500))) if (r.number) out.set(r.id, r.number);
  };
  await load(ids(["sale", "sale_payment"]), (c) =>
    db
      .select({ id: sales.id, number: sales.invoiceNumber })
      .from(sales)
      .where(and(eq(sales.businessId, businessId), inArray(sales.id, c))),
  );
  await load(ids(["purchase"]), (c) =>
    db
      .select({ id: purchases.id, number: purchases.billNumber })
      .from(purchases)
      .where(and(eq(purchases.businessId, businessId), inArray(purchases.id, c))),
  );
  await load(ids(["sale_return"]), (c) =>
    db
      .select({ id: saleReturns.id, number: saleReturns.returnNumber })
      .from(saleReturns)
      .where(and(eq(saleReturns.businessId, businessId), inArray(saleReturns.id, c))),
  );
  await load(ids(["manual_journal"]), (c) =>
    db
      .select({ id: manualJournals.id, number: manualJournals.number })
      .from(manualJournals)
      .where(and(eq(manualJournals.businessId, businessId), inArray(manualJournals.id, c))),
  );
  await load(ids(["purchase_return"]), (c) =>
    db
      .select({ id: purchaseReturns.id, number: purchaseReturns.returnNumber })
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.businessId, businessId), inArray(purchaseReturns.id, c))),
  );
  return out;
}
