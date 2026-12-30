import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  itemBatches,
  items,
  parties,
  purchaseItems,
  purchases,
  stockLedger,
  stockTotals,
  warehouses,
  type DbClient,
} from "@business-suite/db";
import { now } from "@business-suite/types";
import { expiryState, type ExpiryWindow } from "../inventory/expiry";
import { itemStockValue } from "../inventory/list-items-with-stock";

const DAY = 86_400_000;

export interface ExpiryRow {
  batchId: string;
  itemId: string;
  itemName: string;
  batchNo: string;
  expiresOn: number;
  /** "expired" can't be sold; "soon" expires within the window. */
  state: "expired" | "soon";
  /** Stopped from selling (a recall), whatever its expiry. */
  stopped: boolean;
  qty: number;
  /** qty at the item's average cost (paisa). A cost: stripped for cashiers. */
  value: number;
  /** Who it was last bought from: expired stock usually goes back to them. */
  supplierId: string | null;
  supplierName: string | null;
}

export interface ExpiryReport {
  rows: ExpiryRow[];
  expired: { count: number; value: number };
  soon: { count: number; value: number };
}

/**
 * Expiry report (plans/research/batches-and-expiry.md, step 3): batches still in stock that have expired,
 * or expire within the window, soonest first. Stock is counted at the branch's places when one is given.
 */
export async function getExpiryReport(
  db: DbClient,
  input: { businessId: string; window?: ExpiryWindow; branchId?: string | null; asOf?: number },
): Promise<ExpiryReport> {
  const asOf = input.asOf ?? now();
  const window = input.window ?? "90";
  // A batch is good through the whole day of its expiry: "expires within N days" ends N days from now.
  const until = window === "expired" ? asOf - DAY : asOf + Number(window) * DAY;
  const here = input.branchId
    ? sql`${stockLedger.warehouseId} IN (SELECT ${warehouses.id} FROM ${warehouses} WHERE ${warehouses.branchId} = ${input.branchId})`
    : undefined;
  const qty = sql<number>`ROUND(SUM(${stockLedger.changeQty}), 3)`.mapWith(Number);
  const held = await db
    .select({
      batchId: itemBatches.id,
      itemId: items.id,
      itemName: items.name,
      purchasePrice: items.purchasePrice,
      batchNo: itemBatches.batchNo,
      expiresOn: itemBatches.expiresOn,
      stoppedAt: itemBatches.stoppedAt,
      qty,
    })
    .from(stockLedger)
    .innerJoin(itemBatches, eq(itemBatches.id, stockLedger.batchId))
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .where(
      and(
        eq(stockLedger.businessId, input.businessId),
        isNull(items.deletedAt),
        isNotNull(itemBatches.expiresOn),
        sql`${itemBatches.expiresOn} <= ${until}`,
        here,
      ),
    )
    .groupBy(
      itemBatches.id,
      items.id,
      items.name,
      items.purchasePrice,
      itemBatches.batchNo,
      itemBatches.expiresOn,
      itemBatches.stoppedAt,
    )
    .having(sql`ROUND(SUM(${stockLedger.changeQty}), 3) > 0`);
  if (!held.length) return { rows: [], expired: { count: 0, value: 0 }, soon: { count: 0, value: 0 } };

  const itemIds = [...new Set(held.map((h) => h.itemId))];
  const totals = await db
    .select({
      itemId: stockTotals.itemId,
      qty: sql<number>`ROUND(SUM(${stockTotals.qty}), 3)`.mapWith(Number),
      value: sql<number>`SUM(${stockTotals.value})`.mapWith(Number),
    })
    .from(stockTotals)
    .where(and(eq(stockTotals.businessId, input.businessId), inArray(stockTotals.itemId, itemIds)))
    .groupBy(stockTotals.itemId);
  const averageOf = new Map(totals.map((t) => [t.itemId, t]));

  const bought = await db
    .select({ batchId: purchaseItems.batchId, supplierId: parties.id, supplierName: parties.name })
    .from(purchaseItems)
    .innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId))
    .innerJoin(parties, eq(parties.id, purchases.partyId))
    .where(
      and(
        eq(purchases.businessId, input.businessId),
        isNull(purchases.voidedAt),
        inArray(
          purchaseItems.batchId,
          held.map((h) => h.batchId),
        ),
      ),
    )
    .orderBy(desc(purchases.date));
  const supplierOf = new Map<string, { supplierId: string; supplierName: string }>();
  for (const b of bought) if (b.batchId && !supplierOf.has(b.batchId)) supplierOf.set(b.batchId, b);

  const rows: ExpiryRow[] = held
    .map((h) => {
      const total = averageOf.get(h.itemId);
      const unit = itemStockValue(total?.qty ?? 0, total?.value ?? 0, h.purchasePrice).averageCost ?? h.purchasePrice ?? 0;
      const supplier = supplierOf.get(h.batchId);
      return {
        batchId: h.batchId,
        itemId: h.itemId,
        itemName: h.itemName,
        batchNo: h.batchNo,
        expiresOn: h.expiresOn!,
        state: expiryState(h.expiresOn, asOf) === "expired" ? ("expired" as const) : ("soon" as const),
        stopped: h.stoppedAt != null,
        qty: h.qty,
        value: Math.round(h.qty * unit),
        supplierId: supplier?.supplierId ?? null,
        supplierName: supplier?.supplierName ?? null,
      };
    })
    .sort((a, b) => a.expiresOn - b.expiresOn || a.itemName.localeCompare(b.itemName));
  const sum = (state: ExpiryRow["state"]) => {
    const of = rows.filter((r) => r.state === state);
    return { count: of.length, value: of.reduce((s, r) => s + r.value, 0) };
  };
  return { rows, expired: sum("expired"), soon: sum("soon") };
}
