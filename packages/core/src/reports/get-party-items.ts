import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import {
  items,
  parties,
  purchaseItems,
  purchaseReturnItems,
  purchaseReturns,
  purchases,
  type DbClient,
} from "@business-suite/db";
import { getProfitReport, profitLines } from "./get-profit-report";

/** One item bought from a supplier in the period: units and what was paid, less what went back. */
export interface PurchasedItemRow {
  itemId: string;
  name: string;
  units: number;
  /** Paisa paid for the lines (after the bill discount, with their tax), minus returns. */
  amount: number;
}

/**
 * What the shop bought from one supplier (plans/research/reports.md "Items a customer bought",
 * the supplier side): each item's units and amount in the period, returns to them taken off.
 */
export async function getPurchasedItems(
  db: DbClient,
  input: { businessId: string; partyId?: string; dateStart: number; dateEnd: number; branchId?: string },
): Promise<PurchasedItemRow[]> {
  const { businessId, partyId, dateStart, dateEnd, branchId } = input;
  const bought = await db
    .select({
      itemId: purchaseItems.itemId,
      name: items.name,
      units: sql<number>`ROUND(SUM(${purchaseItems.qty}), 3)`,
      // Lines from before per-line amounts keep only their total.
      amount: sql<number>`SUM(COALESCE(${purchaseItems.amount}, ${purchaseItems.lineTotal}))`,
    })
    .from(purchaseItems)
    .innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId))
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .where(
      and(
        eq(purchases.businessId, businessId),
        partyId ? eq(purchases.partyId, partyId) : undefined,
        gte(purchases.date, dateStart),
        lt(purchases.date, dateEnd),
        isNull(purchases.voidedAt),
        branchId ? eq(purchases.branchId, branchId) : undefined,
      ),
    )
    .groupBy(purchaseItems.itemId, items.name);
  const sentBack = await db
    .select({
      itemId: purchaseReturnItems.itemId,
      name: items.name,
      units: sql<number>`ROUND(SUM(${purchaseReturnItems.qty}), 3)`,
      amount: sql<number>`SUM(${purchaseReturnItems.amount})`,
    })
    .from(purchaseReturnItems)
    .innerJoin(purchaseReturns, eq(purchaseReturns.id, purchaseReturnItems.returnId))
    .innerJoin(items, eq(items.id, purchaseReturnItems.itemId))
    .where(
      and(
        eq(purchaseReturns.businessId, businessId),
        isNull(purchaseReturns.voidedAt),
        partyId ? eq(purchaseReturns.partyId, partyId) : undefined,
        gte(purchaseReturns.date, dateStart),
        lt(purchaseReturns.date, dateEnd),
        branchId ? eq(purchaseReturns.branchId, branchId) : undefined,
      ),
    )
    .groupBy(purchaseReturnItems.itemId, items.name);

  const rows = new Map<string, PurchasedItemRow>();
  for (const [r, sign] of [...bought.map((r) => [r, 1] as const), ...sentBack.map((r) => [r, -1] as const)]) {
    const row = rows.get(r.itemId) ?? { itemId: r.itemId, name: r.name, units: 0, amount: 0 };
    row.units += sign * Number(r.units);
    row.amount += sign * Number(r.amount);
    rows.set(r.itemId, row);
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

/** A row of "Items a customer bought": cost and profit only for people who may see costs (null otherwise, and on the bought side). */
export interface PartyItemRow {
  itemId: string;
  name: string;
  units: number;
  /** Sold: net sales (after the bill discount, before tax, less returns). Bought: what was paid, less returns. */
  amount: number;
  cost: number | null;
  profit: number | null;
}

export interface PartyItemsInput {
  businessId: string;
  /** One customer or supplier; left out = every party (an item's own Sales and Purchases tabs). */
  partyId?: string;
  /** "sold": what the shop sold them; "bought": what the shop bought from them. */
  side: "sold" | "bought";
  dateStart: number;
  dateEnd: number;
  branchId?: string;
  withCosts: boolean;
}

/** What a screen asks for; the shop, branch rules and cost visibility come from the session. */
export type PartyItemsQuery = Pick<PartyItemsInput, "partyId" | "side" | "dateStart" | "dateEnd" | "branchId">;

/** One party's items for a period (plans/research/reports.md): sold to them (with profit) or bought from them. */
export async function getPartyItems(db: DbClient, input: PartyItemsInput): Promise<PartyItemRow[]> {
  const { withCosts, side, ...query } = input;
  if (side === "bought") return (await getPurchasedItems(db, query)).map((r) => ({ ...r, cost: null, profit: null }));
  const { items: rows } = await getProfitReport(db, query);
  return rows
    .map((r) => ({
      itemId: r.itemId,
      name: r.name,
      units: r.units,
      amount: r.sales,
      cost: withCosts ? r.cost : null,
      profit: withCosts ? r.profit : null,
    }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

/** One bill (or return) behind a row of "Items a customer bought". Returns carry negative units and amount. */
export interface PartyItemBillRow {
  /** The bill or return; unique per row. */
  id: string;
  kind: "sale" | "saleReturn" | "purchase" | "purchaseReturn";
  number: string | null;
  date: number;
  /** The customer or supplier (null: walk-in, or a return without one). */
  partyName: string | null;
  units: number;
  amount: number;
  /** The sale or purchase bill to open (a return opens the bill it came from; none without one). */
  billId: string | null;
}

export type PartyItemBillsInput = Omit<PartyItemsInput, "withCosts"> & { itemId: string };
export type PartyItemBillsQuery = PartyItemsQuery & { itemId: string };

/**
 * The bills behind one item of "Items a customer bought": each bill's units and amount for that
 * item, and each return as a minus row, so they add up to the item's row exactly. Without a
 * party: every bill that sold (or bought) the item, for the item's own page.
 */
export async function getPartyItemBills(db: DbClient, input: PartyItemBillsInput): Promise<PartyItemBillRow[]> {
  const rows = new Map<string, PartyItemBillRow>();
  const add = (row: PartyItemBillRow) => {
    const seen = rows.get(row.id);
    // An item can be on a bill twice (two lines): one row per bill.
    if (seen) Object.assign(seen, { units: seen.units + row.units, amount: seen.amount + row.amount });
    else rows.set(row.id, row);
  };

  if (input.side === "sold") {
    const { soldLines, returnedLines } = await profitLines(db, input);
    for (const l of soldLines)
      add({
        id: l.saleId,
        kind: "sale",
        number: l.invoiceNumber,
        date: l.date,
        partyName: l.partyName,
        units: l.qty,
        amount: l.sales,
        billId: l.saleId,
      });
    for (const r of returnedLines)
      add({
        id: r.returnId,
        kind: "saleReturn",
        number: r.returnNumber,
        date: r.date,
        partyName: r.partyName,
        units: -r.qty,
        amount: -r.back,
        billId: r.saleId,
      });
  } else {
    const { businessId, partyId, itemId, dateStart, dateEnd, branchId } = input;
    const bought = await db
      .select({
        id: purchases.id,
        number: purchases.billNumber,
        date: purchases.date,
        partyName: parties.name,
        units: purchaseItems.qty,
        amount: sql<number>`COALESCE(${purchaseItems.amount}, ${purchaseItems.lineTotal})`,
      })
      .from(purchaseItems)
      .innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId))
      .leftJoin(parties, eq(parties.id, purchases.partyId))
      .where(
        and(
          eq(purchases.businessId, businessId),
          partyId ? eq(purchases.partyId, partyId) : undefined,
          eq(purchaseItems.itemId, itemId),
          gte(purchases.date, dateStart),
          lt(purchases.date, dateEnd),
          isNull(purchases.voidedAt),
          branchId ? eq(purchases.branchId, branchId) : undefined,
        ),
      );
    for (const b of bought) add({ ...b, kind: "purchase", amount: Number(b.amount), billId: b.id });
    const sentBack = await db
      .select({
        id: purchaseReturns.id,
        number: purchaseReturns.returnNumber,
        date: purchaseReturns.date,
        partyName: parties.name,
        units: purchaseReturnItems.qty,
        amount: purchaseReturnItems.amount,
        billId: purchaseReturns.purchaseId,
      })
      .from(purchaseReturnItems)
      .innerJoin(purchaseReturns, eq(purchaseReturns.id, purchaseReturnItems.returnId))
      .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
      .where(
        and(
          eq(purchaseReturns.businessId, businessId),
          isNull(purchaseReturns.voidedAt),
          partyId ? eq(purchaseReturns.partyId, partyId) : undefined,
          eq(purchaseReturnItems.itemId, itemId),
          gte(purchaseReturns.date, dateStart),
          lt(purchaseReturns.date, dateEnd),
          branchId ? eq(purchaseReturns.branchId, branchId) : undefined,
        ),
      );
    for (const r of sentBack) add({ ...r, kind: "purchaseReturn", units: -r.units, amount: -r.amount });
  }
  return [...rows.values()].sort((a, b) => b.date - a.date || (b.number ?? "").localeCompare(a.number ?? ""));
}
