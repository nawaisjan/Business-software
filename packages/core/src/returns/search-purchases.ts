import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { searchPartyIds } from "../search/full-text";
import { purchases, parties, type DbClient } from "@business-suite/db";
import { containsPattern, likeEscaped } from "../lib/sql";

export interface PurchaseSearchResult {
  id: string;
  billNumber: string | null;
  date: number;
  partyName: string | null;
  total: number;
}

/**
 * Find a purchase to return by the supplier's bill number or name, newest first. An empty
 * query lists the most recent purchases (cash purchases often have neither to search by).
 */
export async function searchPurchases(
  db: DbClient,
  input: { businessId: string; query: string; limit?: number },
): Promise<PurchaseSearchResult[]> {
  const query = input.query.trim();
  const pattern = containsPattern(query);
  // The customer/supplier by name or phone, through the search index.
  const partyIds = query ? await searchPartyIds(db, input.businessId, query, 50) : [];
  return db
    .select({
      id: purchases.id,
      billNumber: purchases.billNumber,
      date: purchases.date,
      partyName: parties.name,
      total: purchases.total,
    })
    .from(purchases)
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(
      and(
        eq(purchases.businessId, input.businessId),
        isNull(purchases.voidedAt),
        query
          ? or(likeEscaped(purchases.billNumber, pattern), partyIds.length ? inArray(purchases.partyId, partyIds) : undefined)
          : undefined,
      ),
    )
    .orderBy(desc(purchases.date))
    .limit(Math.min(Math.max(input.limit ?? 8, 1), 50));
}
