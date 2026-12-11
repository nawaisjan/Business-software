import { and, eq, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { accounts, journalLines, ledgerAccounts, sales, type DbClient } from "@business-suite/db";
import { branchStockValue } from "../costing/stock-cost";
import { checkPeriods, getProfitAndLoss, getProfitAndLossByBar, isTime, type Period } from "../books/statements";
import { getTrialBalance } from "../books/trial-balance";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";
import { salesBetween, topSellingItems, type SalesAnalytics } from "../reports/get-sales-analytics";

const BEST_SELLERS = 5;

/** The owner's Home (plans/research/home-dashboard.md): every figure from the books or the reports behind it. */
export interface HomeOverview {
  /** Sales without tax: [this period so far, the period before up to the same point]. */
  sales: [number, number];
  /** Profit (− a loss), as in Money you made. */
  profit: [number, number];
  /** Running costs (not cost of goods), as in Money you made. */
  expenses: [number, number];
  /** Sales bills made (not voided): [this period so far, the period before up to the same point]. */
  bills: [number, number];
  /** Each figure per bar of the chart, oldest first (Home shows the one picked). */
  chart: { sales: number[]; profit: number[]; expenses: number[]; bills: number[] };
  /** Each cash and bank account with money in it now. */
  cashBank: { name: string; balance: number }[];
  customersOwe: { total: number; overdue: number; overdueCustomers: number };
  youOwe: { total: number; suppliers: number };
  /** Stock at what it cost. */
  stockValue: number;
  bestSellers: SalesAnalytics["topItems"];
}

export interface HomeOverviewQuery {
  current: Period;
  previous: Period;
  bars: Period[];
  /** Balances are as of this moment (post-dated cheques after it don't count yet). */
  asOf: number;
  /**
   * One branch (plans/research/branches.md, B4): its sales, profit, chart, best sellers, its own cash
   * drawer (banks and wallets are shared, so they stay) and stock at its places. What customers and
   * suppliers owe is the business's (one khata), so it stays whole.
   */
  branchId?: string;
}

export async function getHomeOverview(db: DbClient, businessId: string, query: HomeOverviewQuery): Promise<HomeOverview> {
  checkPeriods([query.current, query.previous]);
  if (!isTime(query.asOf)) throw new Error("Choose a valid day.");
  const pair = (values: number[]) => [values[0] ?? 0, values[1] ?? 0] as [number, number];

  const pl = await getProfitAndLoss(db, businessId, [query.current, query.previous], query.branchId);
  const byBar = await getProfitAndLossByBar(db, businessId, query.bars, query.branchId);
  const bills = await countBills(db, businessId, [query.current, query.previous, ...query.bars], query.branchId);
  const balances = await getTrialBalance(db, businessId, { to: query.asOf });
  const byRole = (role: string) => balances.filter((r) => r.role === role).reduce((s, r) => s + r.balance, 0);

  const suppliers = await db
    .select({ partyId: journalLines.partyId })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(
      and(
        eq(journalLines.businessId, businessId),
        eq(ledgerAccounts.role, "payable"),
        isNotNull(journalLines.partyId),
        lte(journalLines.date, query.asOf),
      ),
    )
    .groupBy(journalLines.partyId)
    .having(sql`SUM(${journalLines.amount}) < 0`);

  const ageing = await getReceivablesAgeing(db, businessId, { asOf: query.asOf });
  // Other branches' cash drawers aren't this branch's money.
  const elsewhere = new Set(
    query.branchId
      ? (
          await db
            .select({ id: ledgerAccounts.id })
            .from(ledgerAccounts)
            .innerJoin(accounts, eq(accounts.id, ledgerAccounts.accountId))
            .where(
              and(eq(ledgerAccounts.businessId, businessId), isNotNull(accounts.branchId), ne(accounts.branchId, query.branchId)),
            )
        ).map((r) => r.id)
      : [],
  );
  const sold = salesBetween(businessId, query.current.start, query.current.end + 1);
  return {
    sales: pair(pl.sales.totals),
    profit: pair(pl.profit),
    expenses: pair(pl.costs.totals),
    bills: pair(bills),
    chart: { sales: byBar.sales.totals, profit: byBar.profit, expenses: byBar.costs.totals, bills: bills.slice(2) },
    cashBank: balances
      .filter((r) => r.role === "cash_bank" && !elsewhere.has(r.ledgerAccountId))
      .map((r) => ({ name: r.name, balance: r.balance })),
    customersOwe: {
      total: byRole("receivable"),
      overdue: ageing.totals.overdue,
      overdueCustomers: ageing.rows.filter((r) => r.overdue > 0).length,
    },
    youOwe: { total: -byRole("payable") || 0, suppliers: suppliers.length },
    stockValue: query.branchId ? await branchStockValue(db, businessId, query.branchId) : byRole("inventory"),
    bestSellers: (
      await topSellingItems(db, query.branchId ? and(sold, eq(sales.branchId, query.branchId))! : sold, BEST_SELLERS)
    ).map((r) => ({ ...r, qty: Number(r.qty), sales: Number(r.sales) })),
  };
}

/** How many sales bills (not voided) fall in each period (ends included, like the books), in one query. */
async function countBills(db: DbClient, businessId: string, periods: Period[], branchId?: string): Promise<number[]> {
  const columns = Object.fromEntries(
    periods.map((p, i) => [
      `p${i}`,
      sql<number>`COALESCE(SUM(CASE WHEN ${sales.date} >= ${p.start} AND ${sales.date} <= ${p.end} THEN 1 ELSE 0 END), 0)`,
    ]),
  );
  const [row] = await db
    .select(columns)
    .from(sales)
    .where(and(eq(sales.businessId, businessId), isNull(sales.voidedAt), branchId ? eq(sales.branchId, branchId) : undefined));
  return periods.map((_, i) => Number(row?.[`p${i}`] ?? 0));
}
