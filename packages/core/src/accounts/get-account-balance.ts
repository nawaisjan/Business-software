import { eq, and, sql } from "drizzle-orm";
import { accountLedger, type DbClient } from "@business-suite/db";
import { type Db } from "../lib/db";

export interface GetAccountBalanceInput {
  businessId: string;
  accountId: string;
}

/** Synchronous balance for use inside a transaction (paisa). */
export async function accountBalanceInTx(tx: Db, input: GetAccountBalanceInput): Promise<number> {
  return (
    (
      await tx
        .select({ total: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
        .from(accountLedger)
        .where(and(eq(accountLedger.businessId, input.businessId), eq(accountLedger.accountId, input.accountId)))
    )[0]?.total ?? 0
  );
}

/** Cash-in-hand / bank balance — same derive-from-events rule as stock and party balance. */
export async function getAccountBalance(db: DbClient, input: GetAccountBalanceInput): Promise<number> {
  return accountBalanceInTx(db, input);
}
