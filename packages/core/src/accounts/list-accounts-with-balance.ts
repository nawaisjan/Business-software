import { eq, sql } from "drizzle-orm";
import { accounts, accountLedger, type DbClient, type Account } from "@business-suite/db";

export interface AccountWithBalance extends Account {
  balance: number;
}

export interface ListAccountsWithBalanceInput {
  businessId: string;
}

export async function listAccountsWithBalance(
  db: DbClient,
  input: ListAccountsWithBalanceInput,
): Promise<AccountWithBalance[]> {
  const rows = await db
    .select({
      account: accounts,
      balance: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)`,
    })
    .from(accounts)
    .leftJoin(accountLedger, eq(accountLedger.accountId, accounts.id))
    .where(eq(accounts.businessId, input.businessId))
    .groupBy(accounts.id);

  return rows.map((r) => ({ ...r.account, balance: r.balance }));
}
