import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { sales, saleReturns, ledgerEvents, accounts, accountLedger, type DbClient } from "@business-suite/db";

export interface GetDashboardSummaryInput {
  businessId: string;
  /** Unix ms for the start of "today" in the user's local timezone. */
  todayStart: number;
  /** Unix ms for the start of tomorrow — the exclusive upper bound. */
  todayEnd: number;
  /** Only this branch's sales and returns (a till's cashier sees their own branch). */
  branchId?: string;
}

export interface DashboardSummary {
  todaySales: number;
  totalReceivable: number;
  totalPayable: number;
  cashInHand: number;
}

/**
 * Four numbers, one function — this backs the four metric cards on the Home screen,
 * the single most-viewed screen in the app (project brief §5), so it stays one call
 * instead of four separate round trips from the renderer.
 */
export async function getDashboardSummary(db: DbClient, input: GetDashboardSummaryInput): Promise<DashboardSummary> {
  const [todaySalesRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${sales.total}), 0)` })
    .from(sales)
    .where(
      and(
        eq(sales.businessId, input.businessId),
        gte(sales.date, input.todayStart),
        lt(sales.date, input.todayEnd),
        // A voided sale was reversed in every ledger — it must not count as revenue.
        isNull(sales.voidedAt),
        input.branchId ? eq(sales.branchId, input.branchId) : undefined,
      ),
    );

  // Net of returns given back today (Square/Shopify "net sales").
  const [todayReturnsRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)` })
    .from(saleReturns)
    .where(
      and(
        eq(saleReturns.businessId, input.businessId),
        isNull(saleReturns.voidedAt),
        gte(saleReturns.date, input.todayStart),
        lt(saleReturns.date, input.todayEnd),
        input.branchId ? eq(saleReturns.branchId, input.branchId) : undefined,
      ),
    );

  const partyBalances = await db
    .select({
      partyId: ledgerEvents.partyId,
      balance: sql<number>`SUM(${ledgerEvents.amountDelta})`,
    })
    .from(ledgerEvents)
    .where(eq(ledgerEvents.businessId, input.businessId))
    .groupBy(ledgerEvents.partyId);

  let totalReceivable = 0;
  let totalPayable = 0;
  for (const row of partyBalances) {
    if (row.balance > 0) totalReceivable += row.balance;
    else totalPayable += -row.balance;
  }

  const [cashRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .where(and(eq(accountLedger.businessId, input.businessId), eq(accounts.type, "cash")));

  return {
    todaySales: (todaySalesRow?.total ?? 0) - (todayReturnsRow?.total ?? 0),
    totalReceivable,
    totalPayable,
    cashInHand: cashRow?.total ?? 0,
  };
}
