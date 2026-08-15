import { stockLedger, type DbClient, type NewStockLedgerEntry } from "@business-suite/db";

export type RecordStockChangeInput = Omit<NewStockLedgerEntry, "id" | "createdAt">;

/**
 * Appends one stock movement. Never call this to "correct" a past row by editing it —
 * insert an offsetting entry (e.g. reason: "manual_adjustment") instead. Sufficient-stock
 * checks belong in the caller (e.g. the sale-creation flow), not here — this function's
 * only job is to record what happened.
 */
export async function recordStockChange(db: DbClient, input: RecordStockChangeInput) {
  const [entry] = await db.insert(stockLedger).values(input).returning();
  return entry;
}
