import { and, eq, gte, lt, sql, asc } from "drizzle-orm";
import { accountLedger, type DbClient } from "@business-suite/db";

export interface CashFlowRow {
  id: string;
  date: number;
  reason: string;
  amountDelta: number;
  runningBalance: number;
}

export interface CashFlowReportResult {
  openingBalance: number;
  rows: CashFlowRow[];
  closingBalance: number;
  totalIn: number;
  totalOut: number;
}

export interface GetCashFlowReportInput {
  businessId: string;
  accountId: string;
  dateStart: number;
  dateEnd: number;
}

/** Every entry for one account, oldest first, with a running balance — the account's real cash trail. */
export async function getCashFlowReport(db: DbClient, input: GetCashFlowReportInput): Promise<CashFlowReportResult> {
  const { businessId, accountId, dateStart, dateEnd } = input;

  const [openingRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
    .from(accountLedger)
    .where(and(eq(accountLedger.businessId, businessId), eq(accountLedger.accountId, accountId), lt(accountLedger.createdAt, dateStart)));
  const openingBalance = openingRow?.total ?? 0;

  const entries = await db
    .select({ id: accountLedger.id, date: accountLedger.createdAt, reason: accountLedger.reason, amountDelta: accountLedger.amountDelta })
    .from(accountLedger)
    .where(
      and(
        eq(accountLedger.businessId, businessId),
        eq(accountLedger.accountId, accountId),
        gte(accountLedger.createdAt, dateStart),
        lt(accountLedger.createdAt, dateEnd),
      ),
    )
    .orderBy(asc(accountLedger.createdAt));

  let runningBalance = openingBalance;
  let totalIn = 0;
  let totalOut = 0;
  const rows: CashFlowRow[] = entries.map((entry) => {
    runningBalance += entry.amountDelta;
    if (entry.amountDelta > 0) totalIn += entry.amountDelta;
    else totalOut += -entry.amountDelta;
    return { ...entry, runningBalance };
  });

  return { openingBalance, rows, closingBalance: runningBalance, totalIn, totalOut };
}
