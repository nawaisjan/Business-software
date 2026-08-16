import { sales, saleItems, stockLedger, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createSaleSchema, type CreateSaleInput } from "../validation/sale.schema";
import { calculateInvoiceTotals } from "./calculate-totals";

export interface CreateSaleContext {
  businessId: string;
  branchId?: string;
  warehouseId: string;
  invoiceNumber: string;
  createdBy?: string;
  /** Rupees already collected at the point of sale, e.g. cash handed over immediately. */
  amountReceived?: number;
  /** Which account the amountReceived actually landed in — required whenever amountReceived > 0. */
  receivingAccountId?: string;
}

/**
 * Everything here runs inside one better-sqlite3 transaction, which is synchronous —
 * better-sqlite3 commits the moment the callback returns, so nothing inside may `await`
 * a real async gap (that's why this uses tx.insert(...).returning().get()/.run() instead
 * of the awaited helpers in inventory/ and ledger/, which are for standalone use outside
 * a transaction).
 */
export function createSale(db: DbClient, ctx: CreateSaleContext, rawInput: CreateSaleInput) {
  const input = createSaleSchema.parse(rawInput);

  const totals = calculateInvoiceTotals(
    input.items.map((line) => ({ qty: line.qty, unitPrice: toPaisa(line.unitPrice) })),
    { percent: input.discountPercent, flatAmount: input.discountFlat != null ? toPaisa(input.discountFlat) : undefined },
    { percent: input.taxPercent },
  );

  const amountReceivedPaisa = toPaisa(ctx.amountReceived ?? 0);
  const paymentStatus =
    amountReceivedPaisa <= 0 ? "unpaid" : amountReceivedPaisa >= totals.total ? "paid" : "partial";

  return db.transaction((tx) => {
    const sale = tx
      .insert(sales)
      .values({
        businessId: ctx.businessId,
        branchId: ctx.branchId,
        invoiceNumber: ctx.invoiceNumber,
        partyId: input.partyId,
        date: input.date,
        subtotal: totals.subtotal,
        discount: totals.discountAmount,
        tax: totals.taxAmount,
        total: totals.total,
        paymentStatus,
        paymentMode: input.paymentMode,
        channel: input.channel,
        createdBy: ctx.createdBy,
      })
      .returning()
      .get();

    for (const line of input.items) {
      tx.insert(saleItems)
        .values({
          saleId: sale.id,
          itemId: line.itemId,
          qty: line.qty,
          unitPrice: toPaisa(line.unitPrice),
          lineTotal: toPaisa(line.qty * line.unitPrice),
        })
        .run();

      // Stock always moves out on a sale, regardless of payment status — the goods left
      // the shelf whether or not the customer has paid yet.
      tx.insert(stockLedger)
        .values({
          businessId: ctx.businessId,
          warehouseId: ctx.warehouseId,
          itemId: line.itemId,
          changeQty: -line.qty,
          reason: "sale",
          refType: "sale",
          refId: sale.id,
        })
        .run();
    }

    if (input.partyId) {
      // The full sale amount goes on the party's khata as receivable...
      tx.insert(ledgerEvents)
        .values({
          businessId: ctx.businessId,
          partyId: input.partyId,
          amountDelta: totals.total,
          refType: "sale",
          refId: sale.id,
        })
        .run();

      // ...and whatever was received immediately comes back off it.
      if (amountReceivedPaisa > 0) {
        tx.insert(ledgerEvents)
          .values({
            businessId: ctx.businessId,
            partyId: input.partyId,
            amountDelta: -amountReceivedPaisa,
            refType: "payment",
            refId: sale.id,
          })
          .run();
      }
    }

    // Cash actually landed in an account regardless of whether a party was on the
    // invoice — a walk-in cash sale must still show up as cash-in-hand increasing.
    if (amountReceivedPaisa > 0) {
      if (!ctx.receivingAccountId) {
        throw new Error("receivingAccountId is required when amountReceived > 0");
      }
      tx.insert(accountLedger)
        .values({
          businessId: ctx.businessId,
          accountId: ctx.receivingAccountId,
          amountDelta: amountReceivedPaisa,
          reason: "Sale payment received",
          refType: "sale",
          refId: sale.id,
        })
        .run();
    }

    return sale;
  });
}
