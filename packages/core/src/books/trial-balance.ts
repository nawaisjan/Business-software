import { and, asc, eq, lte, sql } from "drizzle-orm";
import { journalLines, ledgerAccounts, type DbClient, type LedgerAccount } from "@business-suite/db";

export interface TrialBalanceRow {
  ledgerAccountId: string;
  name: string;
  type: LedgerAccount["type"];
  role: LedgerAccount["role"];
  /** Paisa: + debit balance, − credit balance. */
  balance: number;
}

/** Every account's balance up to a date (all of it by default); the balances add up to zero. */
export async function getTrialBalance(db: DbClient, businessId: string, opts: { to?: number } = {}): Promise<TrialBalanceRow[]> {
  const rows = await db
    .select({
      ledgerAccountId: ledgerAccounts.id,
      name: ledgerAccounts.name,
      type: ledgerAccounts.type,
      role: ledgerAccounts.role,
      balance: sql<number>`SUM(${journalLines.amount})`,
    })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(and(eq(journalLines.businessId, businessId), opts.to == null ? undefined : lte(journalLines.date, opts.to)))
    .groupBy(ledgerAccounts.id, ledgerAccounts.name, ledgerAccounts.type, ledgerAccounts.role)
    .orderBy(asc(ledgerAccounts.type), asc(ledgerAccounts.name));
  return rows.map((r) => ({ ...r, balance: Number(r.balance) })).filter((r) => r.balance !== 0);
}
