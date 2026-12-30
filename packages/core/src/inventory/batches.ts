import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  businesses,
  itemBatches,
  items,
  saleReturns,
  stockLedger,
  warehouses,
  type DbClient,
  type StockLedgerEntry,
} from "@business-suite/db";
import { batchInputSchema, updateBatchSchema, type BatchInput, type UpdateBatchInput } from "../validation/batch.schema";
import { fixedId } from "../lib/fixed-id";
import { insertRow, updateRow, type Db } from "../lib/db";
import { now } from "@business-suite/types";
import { recordStockMovement, type MovementCost, type StockMovementInput } from "../costing/stock-cost";
import { expiryState } from "./expiry";
import { roundQty } from "./unit-decimals";

/**
 * Batches and expiry (plans/research/batches-and-expiry.md): stock of an item marked "Has batch" is kept
 * per batch while the shop tracks batches. A batch's stock is the sum of its stock rows; what an item has
 * without a batch (from before, or entered without one) is its "No batch" stock.
 */

/** The items, of these, whose stock must be entered with a batch now. */
export async function itemsNeedingBatch(db: DbClient, businessId: string, itemIds: string[]): Promise<Set<string>> {
  if (!itemIds.length) return new Set();
  const [shop] = await db.select({ on: businesses.trackBatches }).from(businesses).where(eq(businesses.id, businessId));
  if (!shop?.on) return new Set();
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)]), eq(items.hasBatch, true)));
  return new Set(rows.map((r) => r.id));
}

/**
 * The batch for stock of `itemId` coming in: null when the item has no batch now; an error when it needs
 * one and none was given. The same number (any case) and expiry is the same batch; a new one gets an id
 * fixed from them, so two tills that enter it offline make one row.
 */
export async function batchFor(
  tx: DbClient,
  businessId: string,
  itemId: string,
  needed: Set<string>,
  raw: BatchInput | null | undefined,
): Promise<string | null> {
  if (!needed.has(itemId)) return null;
  if (!raw) {
    const [item] = await tx.select({ name: items.name }).from(items).where(eq(items.id, itemId));
    throw new Error(`Type the batch number for ${item?.name ?? "this item"}.`);
  }
  const batch = batchInputSchema.parse(raw);
  const expiresOn = batch.expiresOn ?? null;
  const key = batch.batchNo.toUpperCase();
  const [found] = await tx
    .select({ id: itemBatches.id })
    .from(itemBatches)
    .where(
      and(
        eq(itemBatches.businessId, businessId),
        eq(itemBatches.itemId, itemId),
        sql`UPPER(${itemBatches.batchNo}) = ${key}`,
        expiresOn == null ? isNull(itemBatches.expiresOn) : eq(itemBatches.expiresOn, expiresOn),
      ),
    )
    .limit(1);
  if (found) return found.id;
  const fixed = fixedId("batch", businessId, `${itemId}:${key}:${expiresOn ?? ""}`);
  // A batch whose number or expiry was fixed later keeps its id: this one is new.
  const [taken] = await tx.select({ id: itemBatches.id }).from(itemBatches).where(eq(itemBatches.id, fixed));
  const row = await insertRow(tx, itemBatches, {
    ...(taken ? {} : { id: fixed }),
    businessId,
    itemId,
    batchNo: batch.batchNo,
    expiresOn,
    manufacturedOn: batch.manufacturedOn ?? null,
  });
  return row.id;
}

export interface ItemBatchStock {
  id: string;
  batchNo: string;
  expiresOn: number | null;
  manufacturedOn: number | null;
  stoppedAt: number | null;
  /** In base units, at the branch's places (or everywhere). */
  qty: number;
}

export interface ItemBatches {
  /** Its stock must be entered with a batch now (the shop tracks batches and the item has them). */
  needsBatch: boolean;
  batches: ItemBatchStock[];
  /** Its stock without a batch: from before, or entered while batches were off. */
  noBatchQty: number;
}

/** An item's batches with their stock (earliest expiry first, no expiry last), and its stock without a batch. */
export async function listItemBatches(
  db: DbClient,
  input: { businessId: string; itemId: string; branchId?: string | null },
): Promise<ItemBatches> {
  const here = input.branchId
    ? sql`${stockLedger.warehouseId} IN (SELECT ${warehouses.id} FROM ${warehouses} WHERE ${warehouses.branchId} = ${input.branchId})`
    : sql`1 = 1`;
  const stock = await db
    .select({ batchId: stockLedger.batchId, qty: sql<number>`ROUND(COALESCE(SUM(${stockLedger.changeQty}), 0), 3)` })
    .from(stockLedger)
    .where(and(eq(stockLedger.businessId, input.businessId), eq(stockLedger.itemId, input.itemId), here))
    .groupBy(stockLedger.batchId);
  const qtyOf = new Map(stock.map((r) => [r.batchId, Number(r.qty)]));
  const rows = await db
    .select()
    .from(itemBatches)
    .where(and(eq(itemBatches.businessId, input.businessId), eq(itemBatches.itemId, input.itemId)));
  const batches = rows
    .map((b) => ({
      id: b.id,
      batchNo: b.batchNo,
      expiresOn: b.expiresOn,
      manufacturedOn: b.manufacturedOn,
      stoppedAt: b.stoppedAt,
      qty: qtyOf.get(b.id) ?? 0,
    }))
    .sort((a, b) => (a.expiresOn ?? Infinity) - (b.expiresOn ?? Infinity) || a.batchNo.localeCompare(b.batchNo));
  const needsBatch = (await itemsNeedingBatch(db, input.businessId, [input.itemId])).has(input.itemId);
  return { needsBatch, batches, noBatchQty: qtyOf.get(null) ?? 0 };
}

/** Fixes a batch's number or dates, or stops / allows selling it. */
export async function updateBatch(db: DbClient, businessId: string, raw: UpdateBatchInput) {
  const input = updateBatchSchema.parse(raw);
  const [batch] = await db
    .select()
    .from(itemBatches)
    .where(and(eq(itemBatches.id, input.batchId), eq(itemBatches.businessId, businessId)));
  if (!batch) throw new Error("This batch wasn't found.");
  const updated = await updateRow(db, itemBatches, batch.id, {
    batchNo: input.batchNo,
    expiresOn: input.expiresOn ?? null,
    manufacturedOn: input.manufacturedOn ?? null,
    stoppedAt: input.stopped ? (batch.stoppedAt ?? now()) : null,
  });
  return { before: batch, after: updated! };
}

/**
 * The batch stock of `itemId` goes out from: null when the item has no batch now. For an item that needs
 * one, the batch must be chosen: a batch of this item, or null for its "No batch" stock.
 */
export async function checkBatchOf(
  tx: DbClient,
  businessId: string,
  itemId: string,
  needed: Set<string>,
  batchId: string | null | undefined,
): Promise<string | null> {
  if (!needed.has(itemId)) return null;
  if (batchId === undefined) {
    const [item] = await tx.select({ name: items.name }).from(items).where(eq(items.id, itemId));
    throw new Error(`Choose the batch for ${item?.name ?? "this item"}.`);
  }
  if (batchId === null) return null;
  const [batch] = await tx
    .select({ id: itemBatches.id })
    .from(itemBatches)
    .where(and(eq(itemBatches.id, batchId), eq(itemBatches.businessId, businessId), eq(itemBatches.itemId, itemId)));
  if (!batch) throw new Error("This batch wasn't found.");
  return batch.id;
}

/** Part of a quantity, from one batch (null: the stock without a batch). */
export interface BatchPart {
  batchId: string | null;
  qty: number;
}

/** Quantities are kept to the gram: 0.1 + 0.2 must not leave 0.30000000000000004. */

/**
 * Where `qty` of an item leaves one place from (plans/research/batches-and-expiry.md, step 2): the batch
 * that expires first, then the next, then its stock without a batch. A sale (`anyBatch` false) never takes
 * an expired batch, or one stopped from selling; moving stock (transfers, returns to the supplier) may.
 * What no stock covers leaves as stock without a batch (going below zero, as any shop may allow), unless
 * stock that can't be sold is all that's left: that is refused. A chosen batch takes it all.
 * An item with no batches now (or stock coming in) is one part without a batch.
 */
export async function batchPartsOut(
  tx: Db,
  input: {
    businessId: string;
    warehouseId: string;
    itemId: string;
    qty: number;
    at: number;
    batchId?: string | null;
    anyBatch?: boolean;
  },
): Promise<BatchPart[]> {
  const { businessId, itemId, qty } = input;
  const needed = await itemsNeedingBatch(tx, businessId, [itemId]);
  if (!needed.has(itemId) || qty <= 0) return [{ batchId: null, qty }];
  const stock = await tx
    .select({
      batchId: stockLedger.batchId,
      qty: sql<number>`ROUND(COALESCE(SUM(${stockLedger.changeQty}), 0), 3)`.mapWith(Number),
    })
    .from(stockLedger)
    .where(
      and(eq(stockLedger.businessId, businessId), eq(stockLedger.itemId, itemId), eq(stockLedger.warehouseId, input.warehouseId)),
    )
    .groupBy(stockLedger.batchId);
  const batches = await tx
    .select()
    .from(itemBatches)
    .where(and(eq(itemBatches.businessId, businessId), eq(itemBatches.itemId, itemId)));
  const canSell = (b: (typeof batches)[number]) => !b.stoppedAt && expiryState(b.expiresOn, input.at) !== "expired";

  if (input.batchId !== undefined) {
    if (input.batchId === null) return [{ batchId: null, qty }];
    const chosen = batches.find((b) => b.id === input.batchId);
    if (!chosen) throw new Error("This batch wasn't found.");
    if (!input.anyBatch && !canSell(chosen)) throw new Error(cantSell(chosen.batchNo, !!chosen.stoppedAt));
    return [{ batchId: chosen.id, qty }];
  }

  const have = new Map(stock.map((r) => [r.batchId, r.qty]));
  const usable = batches
    .filter((b) => (have.get(b.id) ?? 0) > 0 && (input.anyBatch || canSell(b)))
    .sort((a, b) => (a.expiresOn ?? Infinity) - (b.expiresOn ?? Infinity) || a.createdAt - b.createdAt);
  const parts: BatchPart[] = [];
  let left = qty;
  for (const b of usable) {
    if (left <= 0) break;
    const take = Math.min(left, have.get(b.id)!);
    parts.push({ batchId: b.id, qty: take });
    left = roundQty(left - take);
  }
  const noBatch = Math.max(0, have.get(null) ?? 0);
  if (left > 0 && noBatch > 0) {
    const take = Math.min(left, noBatch);
    parts.push({ batchId: null, qty: take });
    left = roundQty(left - take);
  }
  if (left > 0) {
    const blocked = batches.filter((b) => (have.get(b.id) ?? 0) > 0 && !canSell(b));
    if (blocked.length) {
      const [item] = await tx.select({ name: items.name }).from(items).where(eq(items.id, itemId));
      const good = roundQty(qty - left);
      throw new Error(
        good > 0
          ? `${item?.name}: only ${good} can be sold. The rest has expired or is not for sale.`
          : `${item?.name}: what is left has expired or is not for sale. It can't be sold.`,
      );
    }
    const last = parts.find((p) => p.batchId === null);
    if (last) last.qty = roundQty(last.qty + left);
    else parts.push({ batchId: null, qty: left });
  }
  return parts;
}

const cantSell = (batchNo: string, stopped: boolean) =>
  stopped ? `Batch ${batchNo} is not for sale.` : `Batch ${batchNo} has expired. It can't be sold.`;

/**
 * Stock leaving one place, batch by batch (batchPartsOut): one costed row per batch, costs added up.
 * `changeQty` is negative; a known value (a purchase return) is shared out by quantity.
 */
export async function recordStockOut(
  tx: Db,
  input: StockMovementInput & { at: number; chosenBatchId?: string | null; anyBatch?: boolean },
): Promise<MovementCost & { entries: StockLedgerEntry[] }> {
  const { at, chosenBatchId, anyBatch, ...row } = input;
  const parts = await batchPartsOut(tx, {
    businessId: row.businessId,
    warehouseId: row.warehouseId,
    itemId: row.itemId,
    qty: -row.changeQty,
    at,
    batchId: chosenBatchId,
    anyBatch,
  });
  return recordParts(tx, row, parts, -1);
}

/**
 * Sold goods coming back on a return of bill `saleId`: into the batches they left from, the first sold
 * first, less what earlier returns of the bill already put back. Anything more, or a return without a
 * bill, comes back without a batch.
 */
export async function recordStockBack(
  tx: Db,
  input: StockMovementInput & { saleId: string | null },
): Promise<MovementCost & { entries: StockLedgerEntry[] }> {
  const { saleId, ...row } = input;
  const needed = await itemsNeedingBatch(tx, row.businessId, [row.itemId]);
  if (!saleId || !needed.has(row.itemId) || row.changeQty <= 0)
    return recordParts(tx, row, [{ batchId: null, qty: row.changeQty }], 1);
  const rows = await tx
    .select({
      batchId: stockLedger.batchId,
      refType: stockLedger.refType,
      qty: stockLedger.changeQty,
    })
    .from(stockLedger)
    .leftJoin(itemBatches, eq(itemBatches.id, stockLedger.batchId))
    .where(
      and(
        eq(stockLedger.businessId, row.businessId),
        eq(stockLedger.itemId, row.itemId),
        sql`(${stockLedger.refType} = 'sale' AND ${stockLedger.refId} = ${saleId}
          OR ${stockLedger.refType} = 'sale_return' AND ${stockLedger.refId} IN (SELECT ${saleReturns.id} FROM ${saleReturns} WHERE ${saleReturns.saleId} = ${saleId}))`,
      ),
    )
    // Back first into the batch that expires first, as it went out. Rows of one bill share a time,
    // so ordering by time left the choice to the database.
    .orderBy(itemBatches.expiresOn, itemBatches.batchNo);
  const open = new Map<string | null, number>();
  for (const r of rows.filter((r) => r.refType === "sale")) open.set(r.batchId, roundQty((open.get(r.batchId) ?? 0) - r.qty));
  for (const r of rows.filter((r) => r.refType === "sale_return"))
    open.set(r.batchId, roundQty((open.get(r.batchId) ?? 0) - r.qty));
  const parts: BatchPart[] = [];
  let left = row.changeQty;
  for (const [batchId, qty] of open) {
    if (left <= 0 || batchId === null || qty <= 0) continue;
    const take = Math.min(left, qty);
    parts.push({ batchId, qty: take });
    left = roundQty(left - take);
  }
  if (left > 0) parts.push({ batchId: null, qty: left });
  return recordParts(tx, row, parts, 1);
}

/** One costed stock row per part (sign -1 out, 1 in), a known value shared by quantity. */
async function recordParts(
  tx: Db,
  input: StockMovementInput,
  parts: BatchPart[],
  sign: 1 | -1,
): Promise<MovementCost & { entries: StockLedgerEntry[] }> {
  const { knownValue, ...row } = input;
  const qty = parts.reduce((sum, p) => sum + p.qty, 0);
  const entries: StockLedgerEntry[] = [];
  let valueDelta = 0;
  let costTotal: number | null = 0;
  let unitCost: number | null = null;
  let valueLeft = knownValue;
  for (const [i, part] of parts.entries()) {
    const value =
      knownValue === undefined || valueLeft === undefined
        ? undefined
        : i === parts.length - 1
          ? valueLeft
          : Math.round((knownValue * part.qty) / qty);
    if (valueLeft !== undefined && value !== undefined) valueLeft -= value;
    const moved = await recordStockMovement(tx, { ...row, changeQty: sign * part.qty, batchId: part.batchId, knownValue: value });
    entries.push(moved.entry);
    unitCost = moved.unitCost;
    valueDelta += moved.valueDelta;
    costTotal = costTotal === null || moved.costTotal === null ? null : costTotal + moved.costTotal;
  }
  // One part keeps the movement's own unit cost; several share their total cost.
  if (parts.length > 1) unitCost = costTotal === null || qty === 0 ? null : Math.round(costTotal / qty);
  return { valueDelta, unitCost, costTotal, entries };
}

/**
 * Stock that can't be sold, by item: what is left in expired batches, or in batches stopped from selling.
 * Counted at the branch's places when one is given; empty when the shop doesn't track batches.
 */
export async function unsellableStock(
  db: DbClient,
  input: { businessId: string; branchId?: string | null; asOf?: number },
): Promise<Map<string, number>> {
  const [shop] = await db.select({ on: businesses.trackBatches }).from(businesses).where(eq(businesses.id, input.businessId));
  if (!shop?.on) return new Map();
  // Good through the whole day of its expiry month's last day (expiry.ts).
  const expiredBefore = (input.asOf ?? now()) - 86_400_000;
  const here = input.branchId
    ? sql`${stockLedger.warehouseId} IN (SELECT ${warehouses.id} FROM ${warehouses} WHERE ${warehouses.branchId} = ${input.branchId})`
    : undefined;
  const rows = await db
    .select({ itemId: stockLedger.itemId, qty: sql<number>`ROUND(SUM(${stockLedger.changeQty}), 3)`.mapWith(Number) })
    .from(stockLedger)
    .innerJoin(itemBatches, eq(itemBatches.id, stockLedger.batchId))
    .where(
      and(
        eq(stockLedger.businessId, input.businessId),
        sql`(${itemBatches.stoppedAt} IS NOT NULL OR ${itemBatches.expiresOn} <= ${expiredBefore})`,
        here,
      ),
    )
    .groupBy(stockLedger.itemId, itemBatches.id)
    .having(sql`ROUND(SUM(${stockLedger.changeQty}), 3) > 0`);
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.itemId, (out.get(r.itemId) ?? 0) + r.qty);
  return out;
}
