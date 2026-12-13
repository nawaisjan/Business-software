import { and, eq, asc, sql } from "drizzle-orm";
import type { TaxKind } from "@business-suite/types";
import { saleReturns, saleReturnItems, saleItems, sales, parties, items, type DbClient } from "@business-suite/db";

export interface SaleReturnDetail {
  id: string;
  returnNumber: string;
  /** The branch the return was taken at (its address prints on the note). */
  branchId: string | null;
  date: number;
  invoiceNumber: string | null;
  partyName: string | null;
  partyPhone: string | null;
  total: number;
  /** Paisa of sales tax, further tax and advance income tax (236H) inside total. */
  tax: number;
  furtherTax: number;
  advanceTax: number;
  /** How the original bill charged tax (null = no sales tax, or no bill): the note prints its tax the same way. */
  pricesIncludeTax: boolean | null;
  refundMethod: string;
  reason: string | null;
  /** tax, furtherTax: paisa inside refund; taxRate/taxKind: the sale line's (null without the bill or sales tax). */
  lines: {
    itemName: string;
    qty: number;
    refund: number;
    restock: boolean;
    tax: number;
    furtherTax: number;
    taxRate: number | null;
    taxKind: TaxKind | null;
  }[];
}

/** A posted return, for printing its credit note. */
export async function getSaleReturnDetail(
  db: DbClient,
  input: { businessId: string; returnId: string },
): Promise<SaleReturnDetail | null> {
  const ret = (
    await db
      .select({
        id: saleReturns.id,
        returnNumber: saleReturns.returnNumber,
        branchId: saleReturns.branchId,
        date: saleReturns.date,
        invoiceNumber: sales.invoiceNumber,
        partyName: parties.name,
        partyPhone: parties.phone,
        total: saleReturns.total,
        tax: saleReturns.tax,
        furtherTax: saleReturns.furtherTax,
        advanceTax: saleReturns.advanceTax,
        pricesIncludeTax: sales.pricesIncludeTax,
        refundMethod: saleReturns.refundMethod,
        reason: saleReturns.reason,
      })
      .from(saleReturns)
      .leftJoin(sales, eq(sales.id, saleReturns.saleId))
      .leftJoin(parties, eq(parties.id, saleReturns.partyId))
      .where(and(eq(saleReturns.id, input.returnId), eq(saleReturns.businessId, input.businessId)))
  )[0];
  if (!ret) return null;
  const lines = await db
    .select({
      itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
      qty: saleReturnItems.qty,
      refund: saleReturnItems.refund,
      restock: saleReturnItems.restock,
      tax: saleReturnItems.tax,
      furtherTax: saleReturnItems.furtherTax,
      taxRate: saleItems.taxRate,
      taxKind: saleItems.taxKind,
    })
    .from(saleReturnItems)
    .innerJoin(items, eq(items.id, saleReturnItems.itemId))
    .leftJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .where(eq(saleReturnItems.returnId, input.returnId))
    .orderBy(asc(saleReturnItems.position));
  return { ...ret, lines };
}
