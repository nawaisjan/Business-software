import { and, eq, inArray, isNotNull, isNull, sql, asc } from "drizzle-orm";
import { searchPartyIds } from "../search/full-text";
import { byRank } from "../search/rank";
import { parties, ledgerEvents, type DbClient, type Party } from "@business-suite/db";

export interface PartyWithBalance extends Party {
  balance: number;
}

export interface ListPartiesWithBalanceInput {
  businessId: string;
  search?: string;
  /** true: only the deleted ones (to restore them); otherwise they're left out. */
  deleted?: boolean;
}

/**
 * One aggregate query instead of N+1 getPartyBalance() calls per row — this is the
 * function the Khata list screen calls directly; it stays correct as the party count
 * grows because the SUM happens in SQL, not in a loop in JS.
 */
export async function listPartiesWithBalance(db: DbClient, input: ListPartiesWithBalanceInput): Promise<PartyWithBalance[]> {
  const matchIds = input.search?.trim() ? await searchPartyIds(db, input.businessId, input.search, 200) : null;
  if (matchIds?.length === 0) return [];
  const rows = await db
    .select({
      party: parties,
      balance: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)`,
    })
    .from(parties)
    .leftJoin(ledgerEvents, eq(ledgerEvents.partyId, parties.id))
    .where(
      and(
        eq(parties.businessId, input.businessId),
        input.deleted ? isNotNull(parties.deletedAt) : isNull(parties.deletedAt),
        matchIds ? inArray(parties.id, matchIds) : undefined,
      ),
    )
    .groupBy(parties.id)
    .orderBy(asc(parties.name));

  const ordered = matchIds ? byRank(rows, matchIds, (r) => r.party.id) : rows;
  return ordered.map((r) => ({ ...r.party, balance: r.balance }));
}
