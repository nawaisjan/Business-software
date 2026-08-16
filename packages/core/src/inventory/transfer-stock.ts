import { stockLedger, type DbClient } from "@business-suite/db";
import { transferStockSchema, type TransferStockInput } from "../validation/inventory.schema";

export interface TransferStockContext {
  businessId: string;
}

/**
 * One transaction, two stock_ledger rows — exactly the paired-entry shape used
 * throughout this codebase (createSale's payment sub-entry, record-party-payment's
 * reversal pair): `-qty` leaves the source warehouse (reason "transfer_out"),
 * `+qty` arrives at the destination (reason "transfer_in", refId pointing back at
 * the transfer_out row so the pair can be reconstructed later). Like every other
 * stock movement, this doesn't check for sufficient stock first — the ledger is
 * append-only and a blocking check here would only cause more trouble the moment
 * two offline devices both try to move the same stock before reconciling.
 */
export function transferStock(db: DbClient, ctx: TransferStockContext, rawInput: TransferStockInput) {
  const input = transferStockSchema.parse(rawInput);

  return db.transaction((tx) => {
    const outEntry = tx
      .insert(stockLedger)
      .values({
        businessId: ctx.businessId,
        warehouseId: input.fromWarehouseId,
        itemId: input.itemId,
        changeQty: -input.qty,
        reason: "transfer_out",
        createdAt: input.date,
      })
      .returning()
      .get();

    const inEntry = tx
      .insert(stockLedger)
      .values({
        businessId: ctx.businessId,
        warehouseId: input.toWarehouseId,
        itemId: input.itemId,
        changeQty: input.qty,
        reason: "transfer_in",
        refType: "transfer",
        refId: outEntry.id,
        createdAt: input.date,
      })
      .returning()
      .get();

    return { outEntry, inEntry };
  });
}
