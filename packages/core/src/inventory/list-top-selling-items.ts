import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { saleItems, sales, type DbClient } from "@business-suite/db";

/**
 * Item ids that sold the most (by quantity) since a date, best first: the till's Favourites
 * tab until the shop pins its own (plans/research/pos-ui.md). Voided sales don't count.
 */
export async function listTopSellingItemIds(db: DbClient, input: { businessId: string; since: number; limit: number }): Promise<string[]> {
  const sold = sql<number>`ROUND(SUM(${saleItems.qty}), 3)`;
  const rows = await db
    .select({ itemId: saleItems.itemId, sold })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(and(eq(sales.businessId, input.businessId), gte(sales.date, input.since), isNull(sales.voidedAt)))
    .groupBy(saleItems.itemId)
    .orderBy(desc(sold), saleItems.itemId)
    .limit(input.limit);
  return rows.map((r) => r.itemId);
}
