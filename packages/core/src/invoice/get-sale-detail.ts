import { eq, and } from "drizzle-orm";
import { sales, saleItems, parties, items, type DbClient } from "@business-suite/db";

export interface SaleDetailLine {
  itemId: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface SaleDetail {
  id: string;
  invoiceNumber: string;
  date: number;
  partyId: string | null;
  partyName: string | null;
  partyPhone: string | null;
  partyAddress: string | null;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentStatus: string;
  lines: SaleDetailLine[];
}

export interface GetSaleDetailInput {
  businessId: string;
  saleId: string;
}

/** Read-only — a posted sale isn't editable from here yet (see record-party-payment.ts's note on why). */
export async function getSaleDetail(db: DbClient, input: GetSaleDetailInput): Promise<SaleDetail | null> {
  const [sale] = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      subtotal: sales.subtotal,
      discount: sales.discount,
      tax: sales.tax,
      total: sales.total,
      paymentStatus: sales.paymentStatus,
      partyId: sales.partyId,
      partyName: parties.name,
      partyPhone: parties.phone,
      partyAddress: parties.address,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(and(eq(sales.id, input.saleId), eq(sales.businessId, input.businessId)));

  if (!sale) return null;

  const lines = await db
    .select({
      itemId: saleItems.itemId,
      itemName: items.name,
      qty: saleItems.qty,
      unitPrice: saleItems.unitPrice,
      lineTotal: saleItems.lineTotal,
    })
    .from(saleItems)
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .where(eq(saleItems.saleId, input.saleId));

  return { ...sale, lines };
}
