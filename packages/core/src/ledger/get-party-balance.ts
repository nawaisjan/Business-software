import { eq, and, sql } from "drizzle-orm";
import { ledgerEvents, type DbClient } from "@business-suite/db";

export interface GetPartyBalanceInput {
  businessId: string;
  partyId: string;
}

/**
 * Positive = the party owes the business (receivable). Negative = the business owes
 * the party (payable). Always derived from ledger_events — see stock-ledger.ts for
 * why nothing here is a mutated running total.
 */
export async function getPartyBalance(db: DbClient, input: GetPartyBalanceInput): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)` })
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.businessId, input.businessId), eq(ledgerEvents.partyId, input.partyId)));

  return row?.total ?? 0;
}
