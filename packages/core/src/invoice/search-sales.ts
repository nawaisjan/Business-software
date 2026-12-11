import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { searchPartyIds } from "../search/full-text";
import { sales, parties, type DbClient } from "@business-suite/db";
import { containsPattern, likeEscaped } from "../lib/sql";

export interface SaleSearchResult {
  id: string;
  invoiceNumber: string;
  date: number;
  partyName: string | null;
  total: number;
  voidedAt: number | null;
}

export interface SearchSalesInput {
  businessId: string;
  query: string;
  limit?: number;
  /** Empty query → the most recent sales instead of nothing (the returns screen). */
  recentWhenEmpty?: boolean;
}

/**
 * Quick lookup for the command palette: matches the invoice number (e.g. "A-000123" or
 * just "123") or the customer's name, newest first. Voided sales are included (flagged)
 * because people look them up too.
 */
export async function searchSales(db: DbClient, input: SearchSalesInput): Promise<SaleSearchResult[]> {
  const query = input.query.trim();
  if (query.length === 0 && !input.recentWhenEmpty) return [];
  const pattern = containsPattern(query);
  // The customer/supplier by name or phone, through the search index.
  const partyIds = query ? await searchPartyIds(db, input.businessId, query, 50) : [];
  const limit = Math.min(Math.max(input.limit ?? 8, 1), 50);

  return (
    db
      .select({
        id: sales.id,
        invoiceNumber: sales.invoiceNumber,
        date: sales.date,
        partyName: parties.name,
        total: sales.total,
        voidedAt: sales.voidedAt,
      })
      .from(sales)
      .leftJoin(parties, eq(parties.id, sales.partyId))
      .where(
        and(
          eq(sales.businessId, input.businessId),
          query
            ? or(likeEscaped(sales.invoiceNumber, pattern), partyIds.length ? inArray(sales.partyId, partyIds) : undefined)
            : undefined,
        ),
      )
      // The bill with exactly this number first (a scanned bill barcode), however many others contain it.
      .orderBy(desc(sql`upper(${sales.invoiceNumber}) = upper(${query})`), desc(sales.date))
      .limit(limit)
  );
}
