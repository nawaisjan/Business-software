import { and, eq, isNull, ne, or, sql, asc } from "drizzle-orm";
import { accounts, accountLedger, type DbClient, type Account } from "@business-suite/db";

export interface AccountWithBalance extends Account {
  balance: number;
}

export interface ListAccountsWithBalanceInput {
  businessId: string;
  /** Closed accounts too (Cash & Bank page, reports). Pickers leave this off. */
  includeClosed?: boolean;
  /** Payment pickers: only this branch's cash drawer, plus the shared banks and wallets (plans/research/branches.md). */
  branchId?: string;
}

export async function listAccountsWithBalance(db: DbClient, input: ListAccountsWithBalanceInput): Promise<AccountWithBalance[]> {
  const rows = await db
    .select({
      account: accounts,
      balance: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)`,
    })
    .from(accounts)
    .leftJoin(accountLedger, eq(accountLedger.accountId, accounts.id))
    .where(
      and(
        eq(accounts.businessId, input.businessId),
        input.includeClosed ? undefined : isNull(accounts.archivedAt),
        input.branchId ? or(ne(accounts.type, "cash"), isNull(accounts.branchId), eq(accounts.branchId, input.branchId)) : undefined,
      ),
    )
    .groupBy(accounts.id)
    // Cash in hand (made at onboarding) first, then accounts in the order they were added.
    .orderBy(asc(accounts.createdAt), asc(accounts.name));

  return rows.map((r) => ({ ...r.account, balance: r.balance }));
}
