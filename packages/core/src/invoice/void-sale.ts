import { eq, and } from "drizzle-orm";
import { sales, stockLedger, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";

export interface VoidSaleContext {
  businessId: string;
}

/**
 * Reverses everything a sale touched — stock, the party's khata, and cash received —
 * by posting offsetting entries in every ledger it originally wrote to, never mutating
 * or deleting the original rows. Same reversal shape as record-party-payment.ts, just
 * extended to three ledger types instead of one, because a sale's effects span all
 * three at once. voidedAt is a display flag (like paymentStatus), not a rewrite of
 * ledger history — the actual money/stock movements stay fully append-only.
 */
export function voidSale(db: DbClient, ctx: VoidSaleContext, saleId: string) {
  return db.transaction((tx) => {
    const sale = tx
      .select()
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.businessId, ctx.businessId)))
      .get();

    if (!sale) {
      throw new Error("Sale not found");
    }
    if (sale.voidedAt) {
      throw new Error("This sale has already been voided.");
    }

    const originalStockEntries = tx
      .select()
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "sale"), eq(stockLedger.refId, saleId)))
      .all();

    for (const entry of originalStockEntries) {
      tx.insert(stockLedger)
        .values({
          businessId: ctx.businessId,
          warehouseId: entry.warehouseId,
          itemId: entry.itemId,
          changeQty: -entry.changeQty,
          reason: "sale_void",
          refType: "reversal",
          refId: entry.id,
        })
        .run();
    }

    // Every party-ledger effect of this sale — the receivable posted at creation, and
    // any payment sub-entry (at creation or via recordSalePayment) — is tagged with
    // this exact saleId as its refId, so one query catches all of them.
    if (sale.partyId) {
      const originalLedgerEvents = tx.select().from(ledgerEvents).where(eq(ledgerEvents.refId, saleId)).all();
      for (const event of originalLedgerEvents) {
        tx.insert(ledgerEvents)
          .values({
            businessId: ctx.businessId,
            partyId: event.partyId,
            amountDelta: -event.amountDelta,
            refType: "reversal",
            refId: event.id,
          })
          .run();
      }
    }

    const originalAccountEntries = tx
      .select()
      .from(accountLedger)
      .where(and(eq(accountLedger.refType, "sale"), eq(accountLedger.refId, saleId)))
      .all();

    for (const entry of originalAccountEntries) {
      tx.insert(accountLedger)
        .values({
          businessId: ctx.businessId,
          accountId: entry.accountId,
          amountDelta: -entry.amountDelta,
          reason: "Sale voided",
          refType: "reversal",
          refId: entry.id,
        })
        .run();
    }

    return tx.update(sales).set({ voidedAt: Date.now() }).where(eq(sales.id, saleId)).returning().get();
  });
}
