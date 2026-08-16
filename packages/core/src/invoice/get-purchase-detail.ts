import { eq, and } from "drizzle-orm";
import { purchases, purchaseItems, parties, items, type DbClient } from "@business-suite/db";

export interface PurchaseDetailLine {
  itemName: string;
  qty: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseDetail {
  id: string;
  billNumber: string | null;
  date: number;
  partyName: string | null;
  total: number;
  paymentStatus: string;
  lines: PurchaseDetailLine[];
}

export interface GetPurchaseDetailInput {
  businessId: string;
  purchaseId: string;
}

/** Read-only — a posted purchase isn't editable from here yet (see record-party-payment.ts's note on why). */
export async function getPurchaseDetail(db: DbClient, input: GetPurchaseDetailInput): Promise<PurchaseDetail | null> {
  const [purchase] = await db
    .select({
      id: purchases.id,
      billNumber: purchases.billNumber,
      date: purchases.date,
      total: purchases.total,
      paymentStatus: purchases.paymentStatus,
      partyName: parties.name,
    })
    .from(purchases)
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(and(eq(purchases.id, input.purchaseId), eq(purchases.businessId, input.businessId)));

  if (!purchase) return null;

  const lines = await db
    .select({
      itemName: items.name,
      qty: purchaseItems.qty,
      unitCost: purchaseItems.unitCost,
      lineTotal: purchaseItems.lineTotal,
    })
    .from(purchaseItems)
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .where(eq(purchaseItems.purchaseId, input.purchaseId));

  return { ...purchase, lines };
}
