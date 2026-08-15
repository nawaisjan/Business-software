import { purchases, purchaseItems, stockLedger, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createPurchaseSchema, type CreatePurchaseInput } from "../validation/purchase.schema";

export interface CreatePurchaseContext {
  businessId: string;
  branchId?: string;
  warehouseId: string;
  /** Rupees already paid to the supplier at the point of purchase. */
  amountPaid?: number;
  /** Which account the amountPaid actually came out of — required whenever amountPaid > 0. */
  payingAccountId?: string;
}

/**
 * Same transaction shape as createSale, mirrored: stock moves IN instead of out, and
 * the ledger sign flips — a credit purchase means the business now owes the supplier,
 * which is the *negative* side of the party balance convention (see ledger-events.ts).
 */
export function createPurchase(db: DbClient, ctx: CreatePurchaseContext, rawInput: CreatePurchaseInput) {
  const input = createPurchaseSchema.parse(rawInput);

  const total = input.items.reduce((sum, line) => sum + toPaisa(line.qty * line.unitCost), 0);
  const amountPaidPaisa = toPaisa(ctx.amountPaid ?? 0);
  const paymentStatus = amountPaidPaisa <= 0 ? "unpaid" : amountPaidPaisa >= total ? "paid" : "partial";

  return db.transaction((tx) => {
    const purchase = tx
      .insert(purchases)
      .values({
        businessId: ctx.businessId,
        branchId: ctx.branchId,
        warehouseId: ctx.warehouseId,
        billNumber: input.billNumber,
        partyId: input.partyId,
        date: input.date,
        total,
        paymentStatus,
      })
      .returning()
      .get();

    for (const line of input.items) {
      tx.insert(purchaseItems)
        .values({
          purchaseId: purchase.id,
          itemId: line.itemId,
          qty: line.qty,
          unitCost: toPaisa(line.unitCost),
          lineTotal: toPaisa(line.qty * line.unitCost),
        })
        .run();

      // Stock always moves in on a purchase, regardless of payment status — the goods
      // arrived whether or not the supplier's been paid yet.
      tx.insert(stockLedger)
        .values({
          businessId: ctx.businessId,
          warehouseId: ctx.warehouseId,
          itemId: line.itemId,
          changeQty: line.qty,
          reason: "purchase",
          refType: "purchase",
          refId: purchase.id,
        })
        .run();
    }

    if (input.partyId) {
      // The full purchase amount is now owed to the supplier (negative = business owes them)...
      tx.insert(ledgerEvents)
        .values({
          businessId: ctx.businessId,
          partyId: input.partyId,
          amountDelta: -total,
          refType: "purchase",
          refId: purchase.id,
        })
        .run();

      // ...and whatever was paid immediately reduces that.
      if (amountPaidPaisa > 0) {
        tx.insert(ledgerEvents)
          .values({
            businessId: ctx.businessId,
            partyId: input.partyId,
            amountDelta: amountPaidPaisa,
            refType: "payment",
            refId: purchase.id,
          })
          .run();
      }
    }

    // Cash actually left an account regardless of whether a supplier was on the bill.
    if (amountPaidPaisa > 0) {
      if (!ctx.payingAccountId) {
        throw new Error("payingAccountId is required when amountPaid > 0");
      }
      tx.insert(accountLedger)
        .values({
          businessId: ctx.businessId,
          accountId: ctx.payingAccountId,
          amountDelta: -amountPaidPaisa,
          reason: "Purchase payment made",
          refType: "purchase",
          refId: purchase.id,
        })
        .run();
    }

    return purchase;
  });
}
