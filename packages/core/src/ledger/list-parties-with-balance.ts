import { eq, sql } from "drizzle-orm";
import { parties, ledgerEvents, type DbClient, type Party } from "@business-suite/db";

export interface PartyWithBalance extends Party {
  balance: number;
}

export interface ListPartiesWithBalanceInput {
  businessId: string;
  search?: string;
}

/**
 * One aggregate query instead of N+1 getPartyBalance() calls per row — this is the
 * function the Khata list screen calls directly; it stays correct as the party count
 * grows because the SUM happens in SQL, not in a loop in JS.
 */
export async function listPartiesWithBalance(
  db: DbClient,
  input: ListPartiesWithBalanceInput,
): Promise<PartyWithBalance[]> {
  const rows = await db
    .select({
      party: parties,
      balance: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)`,
    })
    .from(parties)
    .leftJoin(ledgerEvents, eq(ledgerEvents.partyId, parties.id))
    .where(eq(parties.businessId, input.businessId))
    .groupBy(parties.id);

  const filtered = input.search
    ? rows.filter((r) => r.party.name.toLowerCase().includes(input.search!.toLowerCase()))
    : rows;

  return filtered.map((r) => ({ ...r.party, balance: r.balance }));
}
