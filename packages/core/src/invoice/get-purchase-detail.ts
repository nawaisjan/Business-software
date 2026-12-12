import { billPaymentStatus, partyBillOwed } from "../ledger/bill-matching";
import { eq, and, asc } from "drizzle-orm";
import { purchases, purchaseItems, parties, items, type DbClient } from "@business-suite/db";

export interface PurchaseDetailLine {
  itemName: string;
  qty: number;
  /** The pack it was entered in (null = the base unit) and its size; qty is in base units. */
  unitName: string | null;
  unitFactor: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseDetail {
  id: string;
  billNumber: string | null;
  date: number;
  partyName: string | null;
  total: number;
  /** Discount on the whole bill (paisa); 0 when none. */
  discount: number;
  /** Input tax on the bill (paisa); inside the line amounts when pricesIncludeTax. */
  tax: number;
  pricesIncludeTax: boolean | null;
  /** Extra charges on the supplier's bill (paisa) and what they were for. */
  charges: number;
  chargesLabel: string | null;
  notes: string | null;
  paymentStatus: string;
  /** Paisa still owed to the supplier on this bill (ledger/bill-matching); null without a supplier. */
  owed: number | null;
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
      discount: purchases.discount,
      tax: purchases.tax,
      pricesIncludeTax: purchases.pricesIncludeTax,
      charges: purchases.charges,
      chargesLabel: purchases.chargesLabel,
      notes: purchases.notes,
      date: purchases.date,
      total: purchases.total,
      paymentStatus: purchases.paymentStatus,
      partyId: purchases.partyId,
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
      unitName: purchaseItems.unitName,
      unitFactor: purchaseItems.unitFactor,
      unitCost: purchaseItems.unitCost,
      lineTotal: purchaseItems.lineTotal,
    })
    .from(purchaseItems)
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .where(eq(purchaseItems.purchaseId, input.purchaseId))
    .orderBy(asc(purchaseItems.position));

  const { partyId, ...rest } = purchase;
  const owed = await partyBillOwed(db, input.businessId, { kind: "purchase", id: purchase.id, partyId, voidedAt: null });
  return {
    ...rest,
    paymentStatus: owed === null ? purchase.paymentStatus : billPaymentStatus(owed.owed, purchase.total - owed.returned),
    owed: owed?.owed ?? null,
    lines,
  };
}
