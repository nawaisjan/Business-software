import { and, eq, gte, isNull, lt } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { items, parties, saleItems, saleReturnItems, saleReturns, sales, type DbClient } from "@business-suite/db";
import { listExpenses } from "../expenses/expenses";

export interface ProfitItemRow {
  itemId: string;
  name: string;
  /** Units sold minus units returned. */
  units: number;
  /** Net sales (paisa): after the bill discount, before tax, minus returns. */
  sales: number;
  cost: number;
  profit: number;
}

export interface ProfitBillRow {
  saleId: string;
  invoiceNumber: string;
  date: number;
  partyName: string | null;
  sales: number;
  cost: number;
  profit: number;
  /** Part of this bill was returned in the period (already taken off). */
  hasReturns: boolean;
}

export interface ProfitReport {
  summary: {
    sales: number;
    returns: number;
    netSales: number;
    cost: number;
    grossProfit: number;
    expenses: number;
    netProfit: number;
    /** Units whose cost wasn't recorded at sale time, estimated at today's purchase price. */
    estimatedUnits: number;
  };
  items: ProfitItemRow[];
  bills: ProfitBillRow[];
}

/** A line's share of the bill after the invoice discount, before tax (what the shop earned). */
const afterDiscount = (amount: number, subtotal: number, discount: number) => (subtotal > 0 ? Math.round((amount * (subtotal - discount)) / subtotal) : 0);

/**
 * Profit for a period (plans/research/insights.md, costing.md). Sales are bill lines after
 * the bill discount and before tax; cost is what was stored on each line (estimated at the
 * current purchase price when missing). Returns in the period take their sales back, and
 * their cost too when the goods went back on the shelf. Voided sales count for nothing.
 * Expenses come off for net profit (whole-shop view only, not for one item).
 */
export async function getProfitReport(db: DbClient, input: { businessId: string; dateStart: number; dateEnd: number; itemId?: string }): Promise<ProfitReport> {
  const { businessId, dateStart, dateEnd, itemId } = input;

  const soldLines = (await db
    .select({
      saleId: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      subtotal: sales.subtotal,
      discount: sales.discount,
      charges: sales.charges,
      partyName: parties.name,
      itemId: saleItems.itemId,
      itemName: items.name,
      purchasePrice: items.purchasePrice,
      qty: saleItems.qty,
      lineTotal: saleItems.lineTotal,
      costTotal: saleItems.costTotal,
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(
      and(
        eq(sales.businessId, businessId),
        gte(sales.date, dateStart),
        lt(sales.date, dateEnd),
        isNull(sales.voidedAt),
        itemId ? eq(saleItems.itemId, itemId) : undefined,
      ),
    )
    );

  const originalSale = alias(sales, "original_sale");
  const returnedLines = (await db
    .select({
      saleId: saleReturns.saleId,
      itemId: saleReturnItems.itemId,
      itemName: items.name,
      qty: saleReturnItems.qty,
      refund: saleReturnItems.refund,
      restock: saleReturnItems.restock,
      costTotal: saleReturnItems.costTotal,
      unitPrice: saleItems.unitPrice,
      subtotal: originalSale.subtotal,
      discount: originalSale.discount,
    })
    .from(saleReturnItems)
    .innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId))
    .innerJoin(items, eq(items.id, saleReturnItems.itemId))
    .leftJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .leftJoin(originalSale, eq(originalSale.id, saleReturns.saleId))
    .where(
      and(
        eq(saleReturns.businessId, businessId),
        gte(saleReturns.date, dateStart),
        lt(saleReturns.date, dateEnd),
        itemId ? eq(saleReturnItems.itemId, itemId) : undefined,
      ),
    )
    );

  const byItem = new Map<string, ProfitItemRow>();
  const itemRow = (id: string, name: string) => {
    let row = byItem.get(id);
    if (!row) byItem.set(id, (row = { itemId: id, name, units: 0, sales: 0, cost: 0, profit: 0 }));
    return row;
  };
  const byBill = new Map<string, ProfitBillRow>();
  let sold = 0;
  let returns = 0;
  let cost = 0;
  let estimatedUnits = 0;

  for (const l of soldLines) {
    const lineSales = afterDiscount(l.lineTotal, l.subtotal, l.discount);
    const lineCost = l.costTotal ?? l.qty * (l.purchasePrice ?? 0);
    if (l.costTotal == null) estimatedUnits += l.qty;
    sold += lineSales;
    cost += lineCost;
    const row = itemRow(l.itemId, l.itemName);
    row.units += l.qty;
    row.sales += lineSales;
    row.cost += lineCost;
    let bill = byBill.get(l.saleId);
    if (!bill) {
      byBill.set(l.saleId, (bill = { saleId: l.saleId, invoiceNumber: l.invoiceNumber, date: l.date, partyName: l.partyName, sales: 0, cost: 0, profit: 0, hasReturns: false }));
      // Extra charges (delivery, packing) are takings of the bill with no cost; not of any one item.
      if (!itemId) {
        bill.sales += l.charges;
        sold += l.charges;
      }
    }
    bill.sales += lineSales;
    bill.cost += lineCost;
  }

  for (const r of returnedLines) {
    // Against a bill: what that line earned per unit; without a bill: what was refunded.
    const back = r.unitPrice != null && r.subtotal != null ? afterDiscount(r.qty * r.unitPrice, r.subtotal, r.discount ?? 0) : r.refund;
    const costBack = r.restock ? (r.costTotal ?? 0) : 0;
    returns += back;
    cost -= costBack;
    const row = itemRow(r.itemId, r.itemName);
    row.units -= r.qty;
    row.sales -= back;
    row.cost -= costBack;
    const bill = r.saleId ? byBill.get(r.saleId) : undefined;
    if (bill) {
      bill.sales -= back;
      bill.cost -= costBack;
      bill.hasReturns = true;
    }
  }

  const finish = <T extends { sales: number; cost: number; profit: number }>(rows: Iterable<T>) => [...rows].map((r) => ({ ...r, profit: r.sales - r.cost }));
  const netSales = sold - returns;
  const grossProfit = netSales - cost;
  const expenses = itemId ? 0 : (await listExpenses(db, { businessId, dateStart, dateEnd })).total;

  return {
    summary: { sales: sold, returns, netSales, cost, grossProfit, expenses, netProfit: grossProfit - expenses, estimatedUnits },
    items: finish(byItem.values()).sort((a, b) => b.profit - a.profit),
    bills: finish(byBill.values()).sort((a, b) => b.date - a.date),
  };
}
