import { and, eq, inArray } from "drizzle-orm";
import { stockLedger, type DbClient, type StockLedgerEntry } from "@business-suite/db";
import type { StockLedgerReason } from "@business-suite/types";
import { reverseJournal } from "../books/post-journal";
import { withTransaction, insertRow } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";

export interface UndoStockMovementContext {
  businessId: string;
}

/** Only hand-made movements can be undone; sales/purchases are reversed through their documents (void). */
const UNDOABLE: readonly StockLedgerReason[] = ["manual_adjustment", "transfer_out", "transfer_in"];

/**
 * Undo of a stock in/out or a transfer (the toast's "Undo"): appends one reversal row per
 * original row — opposite quantity and exactly the opposite value, refType "reversal",
 * refId → the original — in one transaction. The originals are never touched (append-only).
 * Pass every row of the movement (a transfer has two) so it can't be half-undone.
 */
export async function undoStockMovement(
  db: DbClient,
  ctx: UndoStockMovementContext,
  entryIds: string[],
): Promise<StockLedgerEntry[]> {
  const ids = [...new Set(entryIds)];
  if (ids.length === 0) throw new Error("Nothing to undo.");

  return withTransaction(db, async (tx) => {
    const originals = await tx
      .select()
      .from(stockLedger)
      .where(and(eq(stockLedger.businessId, ctx.businessId), inArray(stockLedger.id, ids)));
    if (originals.length !== ids.length) throw new Error("Stock movement not found.");
    if (originals.some((e) => !UNDOABLE.includes(e.reason))) {
      throw new Error("Only stock in/out and transfers can be undone here.");
    }
    if (originals.some((e) => e.refType === "stock_transfer")) {
      throw new Error("This is part of a stock transfer. Open the transfer to take it back.");
    }

    const alreadyReversed = await tx
      .select({ id: stockLedger.id })
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "reversal"), inArray(stockLedger.refId, ids)));
    if (alreadyReversed.length > 0) throw new Error("This stock change has already been undone.");

    const reversals = [];
    for (const entry of originals) {
      reversals.push(
        await insertRow(tx, stockLedger, {
          businessId: ctx.businessId,
          warehouseId: entry.warehouseId,
          itemId: entry.itemId,
          changeQty: -entry.changeQty,
          valueDelta: -entry.valueDelta,
          reason: "manual_adjustment",
          ...reversalOf(ctx.businessId, entry.id),
          // The same reason, so the books reverse the same account.
          adjustmentReason: entry.adjustmentReason,
          batchId: entry.batchId,
        }),
      );
    }
    // The books: an adjustment's entry is mirrored (transfers carry no value, so have none).
    for (const entry of originals) {
      await reverseJournal(tx, { businessId: ctx.businessId, date: "original", refTypes: ["adjustment"], refId: entry.id });
    }
    return reversals;
  });
}
