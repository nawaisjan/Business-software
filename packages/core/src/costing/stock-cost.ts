import { and, eq, sql } from "drizzle-orm";
import { items, stockLedger, stockTotals, warehouses, type NewStockLedgerEntry, type StockLedgerEntry } from "@business-suite/db";
import { insertRow, type Db } from "../lib/db";
import { roundQty } from "../inventory/unit-decimals";

/**
 * Weighted average (moving average) costing — see plans/research/costing.md.
 *
 * Every stock_ledger row carries valueDelta: the paisa of stock value it adds or removes.
 * An item's position is SUM(changeQty) and SUM(valueDelta) over all its rows in every
 * warehouse (one average per item, not per warehouse). Average cost = value ÷ qty.
 * Rows only add up, so two offline devices' movements simply combine after sync; the sums are
 * kept ready in stock_totals.
 *
 * Rules:
 * - Outgoing (sale, stock out): leaves at the current average. The movement that empties
 *   stock takes all the remaining value, so no rounding leftover stays behind.
 * - Incoming purchase: adds what was paid. If there was no valid average before (stock 0
 *   or negative, or stock without value), the average restarts at the purchase cost.
 * - Other incoming (opening stock, stock in): at the current average, so it doesn't move.
 * - No valid average → fall back to the item's purchase price; none either → cost unknown
 *   (null, never a silent 0) and the movement carries no value.
 * - Transfers carry no value (the average is per item across warehouses).
 * - Reversals (voids) negate the original row's value exactly — callers copy it.
 */

export interface CostPosition {
  qty: number;
  value: number;
}

export async function getCostPosition(db: Db, businessId: string, itemId: string): Promise<CostPosition> {
  const row = (
    await db
      .select({
        qty: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)`,
        value: sql<number>`COALESCE(SUM(${stockTotals.value}), 0)`,
      })
      .from(stockTotals)
      .where(and(eq(stockTotals.itemId, itemId), eq(stockTotals.businessId, businessId)))
  )[0];
  return { qty: row?.qty ?? 0, value: row?.value ?? 0 };
}

/**
 * Stock value at one branch's places (plans/research/branches.md, B4): the stock there at each
 * item's one average cost (stock on hand with no valid average counts nothing, as in the books).
 */
export async function branchStockValue(db: Db, businessId: string, branchId: string): Promise<number> {
  const here = sql`${stockTotals.warehouseId} IN (SELECT ${warehouses.id} FROM ${warehouses} WHERE ${warehouses.branchId} = ${branchId})`;
  const rows = await db
    .select({
      qty: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)`,
      value: sql<number>`COALESCE(SUM(${stockTotals.value}), 0)`,
      here: sql<number>`ROUND(COALESCE(SUM(CASE WHEN ${here} THEN ${stockTotals.qty} ELSE 0 END), 0), 3)`,
    })
    .from(stockTotals)
    .where(eq(stockTotals.businessId, businessId))
    .groupBy(stockTotals.itemId);
  return Math.round(
    rows.reduce((sum, r) => {
      const avg = averageCost({ qty: Number(r.qty), value: Number(r.value) });
      return sum + (avg != null && Number(r.here) > 0 ? Number(r.here) * avg : 0);
    }, 0),
  );
}

/** Exact (unrounded) average paisa per unit, or null when the position has no valid average. */
export function averageCost(position: CostPosition): number | null {
  return position.qty > 0 && position.value > 0 ? position.value / position.qty : null;
}

async function fallbackCost(db: Db, businessId: string, itemId: string): Promise<number | null> {
  const item = (
    await db
      .select({ purchasePrice: items.purchasePrice })
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.businessId, businessId)))
  )[0];
  return item?.purchasePrice != null && item.purchasePrice > 0 ? item.purchasePrice : null;
}

/** The cost a unit would go out at right now (exact paisa), or null if unknown. */
export async function currentUnitCost(db: Db, businessId: string, itemId: string): Promise<number | null> {
  return averageCost(await getCostPosition(db, businessId, itemId)) ?? (await fallbackCost(db, businessId, itemId));
}

export interface MovementCost {
  /** stock_ledger.valueDelta for this movement. */
  valueDelta: number;
  /** Outgoing only: rounded paisa per unit, null when unknown. */
  unitCost: number | null;
  /** Outgoing only: exact paisa for the whole quantity, null when unknown. */
  costTotal: number | null;
}

/**
 * Value of a movement of changeQty (signed) at this moment.
 * knownValue: the exact paisa this quantity is worth, when the document knows it — a purchase
 * (what was paid; sets/blends the average), a sale return (the cost it left with), a purchase
 * return (the rate it came in at). Without it, stock moves at the current average.
 */
export async function costMovement(
  db: Db,
  input: { businessId: string; itemId: string; changeQty: number; knownValue?: number },
): Promise<MovementCost> {
  const position = await getCostPosition(db, input.businessId, input.itemId);
  const avg = averageCost(position);

  if (input.changeQty < 0) {
    const qty = -input.changeQty;
    if (input.knownValue != null) {
      return { valueDelta: -input.knownValue, unitCost: Math.round(input.knownValue / qty), costTotal: input.knownValue };
    }
    let costTotal: number | null;
    let unit: number | null;
    if (avg != null) {
      unit = avg;
      // Emptying the shelf exactly: take everything that's left, rounding included.
      costTotal = qty === position.qty ? position.value : Math.round(qty * avg);
    } else {
      unit = await fallbackCost(db, input.businessId, input.itemId);
      costTotal = unit != null ? Math.round(qty * unit) : null;
    }
    return { valueDelta: -(costTotal ?? 0), unitCost: unit != null ? Math.round(unit) : null, costTotal };
  }

  if (input.changeQty === 0) return { valueDelta: 0, unitCost: null, costTotal: null };

  const qty = input.changeQty;
  let incomingUnit: number | null;
  if (input.knownValue != null) {
    incomingUnit = input.knownValue / qty;
    if (avg != null) {
      return { valueDelta: input.knownValue, unitCost: null, costTotal: null };
    }
  } else {
    incomingUnit = avg ?? (await fallbackCost(db, input.businessId, input.itemId));
    if (incomingUnit == null) return { valueDelta: 0, unitCost: null, costTotal: null };
    if (avg != null) return { valueDelta: Math.round(qty * avg), unitCost: null, costTotal: null };
  }

  // No valid average before this movement: restart it at the incoming cost, so the stock
  // on hand afterwards is worth (new qty × that cost) whatever the value was before.
  const newQty = roundQty(position.qty + qty);
  return { valueDelta: Math.round(newQty * incomingUnit) - position.value, unitCost: null, costTotal: null };
}

export type StockMovementInput = Omit<NewStockLedgerEntry, "createdAt" | "valueDelta"> & {
  createdAt?: number;
  /** Exact paisa this quantity is worth, when the document knows it (see costMovement). */
  knownValue?: number;
};

/**
 * The one way to append a costed stock movement (synchronous — call inside a transaction).
 * Returns the row plus the cost it went out at (for stamping on sale lines).
 */
export async function recordStockMovement(
  tx: Db,
  input: StockMovementInput,
): Promise<MovementCost & { entry: StockLedgerEntry }> {
  const { knownValue, ...row } = input;
  const [item] = await tx
    .select({ name: items.name, isService: items.isService })
    .from(items)
    .where(and(eq(items.id, row.itemId), eq(items.businessId, row.businessId)));
  if (item?.isService) throw new Error(`${item.name} is a service: it has no stock.`);
  const cost = await costMovement(tx, {
    businessId: row.businessId,
    itemId: row.itemId,
    changeQty: row.changeQty,
    knownValue,
  });
  const entry = await insertRow(tx, stockLedger, { ...row, valueDelta: cost.valueDelta });
  return { ...cost, entry };
}
