import { and, eq, inArray } from "drizzle-orm";
import { items, stockLedger, warehouses, type DbClient, type StockLedgerEntry } from "@business-suite/db";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { withTransaction, insertRow, type Db } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { reverseJournal } from "../books/post-journal";
import { recordDeletion, refuseIfClosed, refuseOtherBranch, type DeleteContext } from "../deletions/deletions";
import { stockComingOut, type DeleteEffects } from "../deletions/reverse-document";
import { now } from "@business-suite/types";

/** Stock in/out made by hand: the Stock In / Out form and bulk stock edits (their own documents). */
const HAND_MADE = ["adjustment", "bulk_update"];
export const isHandMadeStock = (row: { reason: string; refType: string | null }) =>
  row.reason === "manual_adjustment" && HAND_MADE.includes(row.refType ?? "");

async function findAdjustment(tx: Db, businessId: string, rowId: string) {
  const [row] = await tx
    .select({ entry: stockLedger, name: items.name, branchId: warehouses.branchId })
    .from(stockLedger)
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
    .where(and(eq(stockLedger.businessId, businessId), eq(stockLedger.id, rowId)));
  if (!row) throw new Error("Stock change not found.");
  if (!isHandMadeStock(row.entry)) {
    throw new Error("Only stock in/out can be deleted here. Sales, purchases and transfers are changed from their own pages.");
  }
  return row;
}

async function checkAdjustment(tx: Db, ctx: DeleteContext, row: Awaited<ReturnType<typeof findAdjustment>>) {
  const refused = (blocked: string): DeleteEffects => ({ blocked, belowZero: [], money: [] });
  const [undone] = await tx
    .select({ id: stockLedger.id })
    .from(stockLedger)
    .where(
      and(eq(stockLedger.businessId, ctx.businessId), eq(stockLedger.refType, "reversal"), eq(stockLedger.refId, row.entry.id)),
    );
  if (undone) return refused("This stock change is already undone.");
  try {
    await refuseOtherBranch(tx, ctx, row.branchId, "This stock change");
    await refuseIfClosed(tx, ctx.businessId, row.entry.createdAt, "this stock change");
  } catch (e) {
    return refused((e as Error).message);
  }
  // Stock in: what came in may have been sold since. Stock out: deleting it only adds stock back.
  const added = row.entry.changeQty > 0 ? [{ ...row.entry, name: row.name, qty: row.entry.changeQty }] : [];
  return { ...(await stockComingOut(tx, ctx.businessId, added)), money: [] };
}

/** For the delete box: whether this stock in/out can be deleted, and which stock would go below zero. */
export async function checkStockAdjustmentDelete(db: DbClient, ctx: DeleteContext, rowId: string): Promise<DeleteEffects> {
  return checkAdjustment(db, ctx, await findAdjustment(db, ctx.businessId, rowId));
}

/**
 * Delete a stock in/out later (plans/research/bills.md "Deleted bills", step 4): a reversal row at
 * exactly the value it moved, its books entry mirrored on the delete day, and who and why kept.
 * The row itself stays in the stock book. (Right after saving, the toast's Undo does the same without a reason.)
 */
export async function voidStockAdjustment(
  db: DbClient,
  ctx: DeleteContext,
  rowId: string,
  rawWhy: DeleteReasonInput,
): Promise<StockLedgerEntry> {
  const why = deleteReasonSchema.parse(rawWhy);
  return withTransaction(db, async (tx) => {
    const row = await findAdjustment(tx, ctx.businessId, rowId);
    const { blocked } = await checkAdjustment(tx, ctx, row);
    if (blocked) throw new Error(blocked);
    const at = now();
    const reversal = await insertRow(tx, stockLedger, {
      businessId: ctx.businessId,
      warehouseId: row.entry.warehouseId,
      itemId: row.entry.itemId,
      changeQty: -row.entry.changeQty,
      valueDelta: -row.entry.valueDelta,
      reason: "adjustment_void",
      ...reversalOf(ctx.businessId, row.entry.id),
      adjustmentReason: row.entry.adjustmentReason,
      batchId: row.entry.batchId,
      createdAt: at,
    });
    await reverseJournal(tx, { businessId: ctx.businessId, date: "original", refTypes: ["adjustment"], refId: row.entry.id });
    await recordDeletion(tx, ctx, "stock_adjustment", row.entry.id, why);
    return reversal;
  });
}

/** A stock in/out as its form shows it: for "Bring back" (the form filled in again). */
export async function getStockAdjustment(db: DbClient, businessId: string, rowId: string) {
  const { entry, name } = await findAdjustment(db, businessId, rowId);
  return {
    id: entry.id,
    itemId: entry.itemId,
    itemName: name,
    warehouseId: entry.warehouseId,
    direction: entry.changeQty > 0 ? ("in" as const) : ("out" as const),
    qty: Math.abs(entry.changeQty),
    reason: entry.adjustmentReason,
    note: entry.note,
  };
}
export type StockAdjustmentView = Awaited<ReturnType<typeof getStockAdjustment>>;

/** Which of these stock rows were undone (deleted, or the toast's Undo): they can't be deleted again. */
export async function undoneStockRows(db: DbClient, businessId: string, rowIds: string[]): Promise<Set<string>> {
  if (rowIds.length === 0) return new Set();
  const rows = await db
    .select({ refId: stockLedger.refId })
    .from(stockLedger)
    .where(and(eq(stockLedger.businessId, businessId), eq(stockLedger.refType, "reversal"), inArray(stockLedger.refId, rowIds)));
  return new Set(rows.map((r) => r.refId!));
}
