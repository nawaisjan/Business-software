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

/** One customer's takings and profit in the period (walk-in sales together: partyId null). */
export interface ProfitPartyRow {
  partyId: string | null;
  name: string | null;
  /** Bills in the period (returns don't count as bills). */
  bills: number;
  sales: number;
  cost: number;
  profit: number;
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
  customers: ProfitPartyRow[];
}

/** Most profit first; ties by name (walk-ins, with none, last) so the order never changes between loads. */
const byProfit = (a: { profit: number; name: string | null }, b: { profit: number; name: string | null }) =>
  b.profit - a.profit || (a.name == null ? 1 : 0) - (b.name == null ? 1 : 0) || (a.name ?? "").localeCompare(b.name ?? "");

/** A line's share of the bill after the invoice discount, before tax (what the shop earned). */
const afterDiscount = (amount: number, subtotal: number, discount: number) =>
  subtotal > 0 ? Math.round((amount * (subtotal - discount)) / subtotal) : 0;

export interface ProfitInput {
  businessId: string;
  dateStart: number;
  dateEnd: number;
  itemId?: string;
  partyId?: string;
  branchId?: string;
}

/**
 * The bill lines and returned lines a profit figure is made of, each with what it earned
 * (`sales`, after the bill discount, before tax) and cost; returns with what they took back.
 * Shared by the Profit report and the bills behind one customer's item.
 */
export async function profitLines(db: DbClient, input: ProfitInput) {
  const { businessId, dateStart, dateEnd, itemId, partyId, branchId } = input;
  const sold = await db
    .select({
      saleId: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      subtotal: sales.subtotal,
      discount: sales.discount,
      charges: sales.charges,
      partyId: sales.partyId,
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
        partyId ? eq(sales.partyId, partyId) : undefined,
        branchId ? eq(sales.branchId, branchId) : undefined,
      ),
    );

  const originalSale = alias(sales, "original_sale");
  const returned = await db
    .select({
      returnId: saleReturns.id,
      returnNumber: saleReturns.returnNumber,
      date: saleReturns.date,
      saleId: saleReturns.saleId,
      partyId: saleReturns.partyId,
      partyName: parties.name,
      itemId: saleReturnItems.itemId,
      itemName: items.name,
      qty: saleReturnItems.qty,
      refund: saleReturnItems.refund,
      restock: saleReturnItems.restock,
      costTotal: saleReturnItems.costTotal,
      soldQty: saleItems.qty,
      lineTotal: saleItems.lineTotal,
      subtotal: originalSale.subtotal,
      discount: originalSale.discount,
    })
    .from(saleReturnItems)
    .innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId))
    .innerJoin(items, eq(items.id, saleReturnItems.itemId))
    .leftJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .leftJoin(originalSale, eq(originalSale.id, saleReturns.saleId))
    .leftJoin(parties, eq(parties.id, saleReturns.partyId))
    .where(
      and(
        eq(saleReturns.businessId, businessId),
        isNull(saleReturns.voidedAt),
        gte(saleReturns.date, dateStart),
        lt(saleReturns.date, dateEnd),
        itemId ? eq(saleReturnItems.itemId, itemId) : undefined,
        partyId ? eq(saleReturns.partyId, partyId) : undefined,
        branchId ? eq(saleReturns.branchId, branchId) : undefined,
      ),
    );
  return {
    soldLines: sold.map((l) => ({
      ...l,
      sales: afterDiscount(l.lineTotal, l.subtotal, l.discount),
      cost: l.costTotal ?? l.qty * (l.purchasePrice ?? 0),
      estimated: l.costTotal == null,
    })),
    returnedLines: returned.map((r) => ({
      ...r,
      // Against a bill: what that line earned per unit; without a bill: what was refunded.
      back:
        r.soldQty != null && r.lineTotal != null && r.subtotal != null
          ? afterDiscount((r.qty * r.lineTotal) / r.soldQty, r.subtotal, r.discount ?? 0)
          : r.refund,
      costBack: r.restock ? (r.costTotal ?? 0) : 0,
    })),
  };
}

/**
 * Profit for a period (plans/research/insights.md, costing.md). Sales are bill lines after
 * the bill discount and before tax; cost is what was stored on each line (estimated at the
 * current purchase price when missing). Returns in the period take their sales back, and
 * their cost too when the goods went back on the shelf. Voided sales count for nothing.
 * Expenses come off for net profit (whole-shop view only, not for one item or one customer).
 * `partyId`: one customer's bills and returns only (what they bought, and what it earned).
 * `branchId`: that branch's bills, returns and expenses only.
 */
export async function getProfitReport(db: DbClient, input: ProfitInput): Promise<ProfitReport> {
  const { dateStart, dateEnd, itemId, partyId, branchId, businessId } = input;
  const { soldLines, returnedLines } = await profitLines(db, input);

  const byItem = new Map<string, ProfitItemRow>();
  const itemRow = (id: string, name: string) => {
    let row = byItem.get(id);
    if (!row) byItem.set(id, (row = { itemId: id, name, units: 0, sales: 0, cost: 0, profit: 0 }));
    return row;
  };
  const byBill = new Map<string, ProfitBillRow>();
  const byParty = new Map<string | null, ProfitPartyRow>();
  const partyRow = (id: string | null, name: string | null) => {
    let row = byParty.get(id);
    if (!row) byParty.set(id, (row = { partyId: id, name, bills: 0, sales: 0, cost: 0, profit: 0 }));
    return row;
  };
  let sold = 0;
  let returns = 0;
  let cost = 0;
  let estimatedUnits = 0;

  for (const l of soldLines) {
    const { sales: lineSales, cost: lineCost } = l;
    if (l.estimated) estimatedUnits += l.qty;
    sold += lineSales;
    cost += lineCost;
    const row = itemRow(l.itemId, l.itemName);
    row.units += l.qty;
    row.sales += lineSales;
    row.cost += lineCost;
    const customer = partyRow(l.partyId, l.partyName);
    let bill = byBill.get(l.saleId);
    if (!bill) {
      byBill.set(
        l.saleId,
        (bill = {
          saleId: l.saleId,
          invoiceNumber: l.invoiceNumber,
          date: l.date,
          partyName: l.partyName,
          sales: 0,
          cost: 0,
          profit: 0,
          hasReturns: false,
        }),
      );
      customer.bills += 1;
      // Extra charges (delivery, packing) are takings of the bill with no cost; not of any one item.
      if (!itemId) {
        bill.sales += l.charges;
        customer.sales += l.charges;
        sold += l.charges;
      }
    }
    bill.sales += lineSales;
    bill.cost += lineCost;
    customer.sales += lineSales;
    customer.cost += lineCost;
  }

  for (const r of returnedLines) {
    const { back, costBack } = r;
    returns += back;
    cost -= costBack;
    const row = itemRow(r.itemId, r.itemName);
    row.units -= r.qty;
    row.sales -= back;
    row.cost -= costBack;
    const customer = partyRow(r.partyId, r.partyName);
    customer.sales -= back;
    customer.cost -= costBack;
    const bill = r.saleId ? byBill.get(r.saleId) : undefined;
    if (bill) {
      bill.sales -= back;
      bill.cost -= costBack;
      bill.hasReturns = true;
    }
  }

  const finish = <T extends { sales: number; cost: number; profit: number }>(rows: Iterable<T>) =>
    [...rows].map((r) => ({ ...r, profit: r.sales - r.cost }));
  const netSales = sold - returns;
  const grossProfit = netSales - cost;
  const expenses = itemId || partyId ? 0 : (await listExpenses(db, { businessId, dateStart, dateEnd, branchId })).total;

  return {
    summary: { sales: sold, returns, netSales, cost, grossProfit, expenses, netProfit: grossProfit - expenses, estimatedUnits },
    items: finish(byItem.values()).sort(byProfit),
    bills: finish(byBill.values()).sort((a, b) => b.date - a.date),
    customers: finish(byParty.values()).sort(byProfit),
  };
}
