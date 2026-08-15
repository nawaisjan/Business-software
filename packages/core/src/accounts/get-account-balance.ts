import { eq, and, sql } from "drizzle-orm";
import { accountLedger, type DbClient } from "@business-suite/db";

export interface GetAccountBalanceInput {
  businessId: string;
  accountId: string;
}

/** Cash-in-hand / bank balance — same derive-from-events rule as stock and party balance. */
export async function getAccountBalance(db: DbClient, input: GetAccountBalanceInput): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
    .from(accountLedger)
    .where(and(eq(accountLedger.businessId, input.businessId), eq(accountLedger.accountId, input.accountId)));

  return row?.total ?? 0;
}
