import { and, eq, gte, lt, sql } from "drizzle-orm";
import { saleItems, sales, items, type DbClient } from "@business-suite/db";

export interface ItemProfitSummary {
  unitsSold: number;
  totalSales: number;
  totalCost: number;
  profit: number;
}

export interface GetItemProfitSummaryInput {
  businessId: string;
  itemId: string;
  dateStart: number;
  dateEnd: number;
}

/**
 * Cost is approximated as unitsSold × the item's CURRENT purchase price — sale_items
 * never recorded a cost-at-time-of-sale column, so true historical COGS (FIFO/LIFO)
 * isn't available here. This matches how lightweight billing apps typically report
 * profit (current cost basis), not full inventory accounting.
 */
export async function getItemProfitSummary(
  db: DbClient,
  input: GetItemProfitSummaryInput,
): Promise<ItemProfitSummary> {
  const [row] = await db
    .select({
      unitsSold: sql<number>`COALESCE(SUM(${saleItems.qty}), 0)`,
      totalSales: sql<number>`COALESCE(SUM(${saleItems.lineTotal}), 0)`,
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .where(
      and(
        eq(saleItems.itemId, input.itemId),
        eq(sales.businessId, input.businessId),
        gte(sales.date, input.dateStart),
        lt(sales.date, input.dateEnd),
      ),
    );

  const [item] = await db.select({ purchasePrice: items.purchasePrice }).from(items).where(eq(items.id, input.itemId));

  const unitsSold = row?.unitsSold ?? 0;
  const totalSales = row?.totalSales ?? 0;
  const totalCost = unitsSold * (item?.purchasePrice ?? 0);

  return { unitsSold, totalSales, totalCost, profit: totalSales - totalCost };
}
