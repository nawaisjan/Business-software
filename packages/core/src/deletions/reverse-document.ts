import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { accountLedger, accounts, businesses, items, ledgerEvents, stockLedger } from "@business-suite/db";
import type { StockLedgerReason } from "@business-suite/types";
import type { Db } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { reverseJournal } from "../books/post-journal";
import { stockAt } from "../inventory/service-items";

/** A posted document as its ledger rows know it: refType + refId (plans/research/bills.md "Deleted bills"). */
export interface DocumentRef {
  refType: string;
  refId: string;
}

/** What deleting a document would do, shown in the delete box before anyone confirms. */
export interface DeleteEffects {
  /** Why it can't be deleted; null when it can. */
  blocked: string | null;
  /** Items whose stock would go below zero because what it added was partly sold or moved since. */
  belowZero: { name: string; after: number }[];
  /** Money that moves back, per account (paisa): + goes back in, − comes out. */
  money: { account: string; amount: number }[];
}

/** The stock and money a delete moves back (the below-zero rule: `stockComingOut`; owner's choice, 2026-12-13). */
export async function deleteEffects(tx: Db, businessId: string, doc: DocumentRef): Promise<DeleteEffects> {
  const added = await tx
    .select({
      warehouseId: stockLedger.warehouseId,
      itemId: stockLedger.itemId,
      name: items.name,
      qty: sql<number>`ROUND(SUM(${stockLedger.changeQty}), 3)`,
    })
    .from(stockLedger)
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .where(
      and(
        eq(stockLedger.businessId, businessId),
        eq(stockLedger.refType, doc.refType),
        eq(stockLedger.refId, doc.refId),
        gt(stockLedger.changeQty, 0),
      ),
    )
    .groupBy(stockLedger.warehouseId, stockLedger.itemId, items.name);
  const money = (
    await tx
      .select({ account: accounts.name, amount: sql<number>`-SUM(${accountLedger.amountDelta})` })
      .from(accountLedger)
      .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
      .where(
        and(eq(accountLedger.businessId, businessId), eq(accountLedger.refType, doc.refType), eq(accountLedger.refId, doc.refId)),
      )
      .groupBy(accounts.name)
  )
    .map((r) => ({ account: r.account, amount: Number(r.amount) }))
    .filter((m) => m.amount !== 0);

  const stock = await stockComingOut(tx, businessId, added);
  return stock.blocked ? { ...stock, money: [] } : { ...stock, money };
}

/**
 * Stock a delete takes back out: what has since been sold or moved would go below zero. Allowed
 * with a warning, or refused when the shop stops stock going below zero (Settings → Items).
 */
export async function stockComingOut(
  tx: Db,
  businessId: string,
  added: { warehouseId: string; itemId: string; name: string; qty: number }[],
): Promise<Pick<DeleteEffects, "blocked" | "belowZero">> {
  const belowZero: { name: string; have: number; qty: number }[] = [];
  for (const warehouseId of new Set(added.map((a) => a.warehouseId))) {
    const here = added.filter((a) => a.warehouseId === warehouseId);
    const onHand = await stockAt(
      tx,
      businessId,
      warehouseId,
      here.map((a) => a.itemId),
    );
    for (const a of here) {
      const have = onHand.get(a.itemId) ?? 0;
      if (Number(a.qty) > have) belowZero.push({ name: a.name, have, qty: Number(a.qty) });
    }
  }
  if (belowZero.length === 0) return { blocked: null, belowZero: [] };
  const [shop] = await tx.select({ on: businesses.stopSaleBelowZero }).from(businesses).where(eq(businesses.id, businessId));
  if (shop?.on) {
    const first = belowZero[0]!;
    return {
      blocked: `${first.name}: only ${Math.max(0, first.have)} left, but this added ${first.qty} (some were sold). Add stock first, or turn off "Stop sale when stock would go below zero" in Settings → Items.`,
      belowZero: [],
    };
  }
  return { blocked: null, belowZero: belowZero.map((l) => ({ name: l.name, after: l.have - l.qty })) };
}

/**
 * Undoes a document in every ledger it wrote, by new rows that point at the old ones (never an
 * edit): stock at exactly the value it moved, the khata rows (`khataRefTypes`, default its own
 * refType), its money, and its books entry, mirrored on the day of the delete.
 */
export async function reverseDocument(
  tx: Db,
  businessId: string,
  doc: DocumentRef & { khataRefTypes?: string[]; stockReason: StockLedgerReason; moneyReason: string; at: number },
): Promise<void> {
  const stockRows = await tx
    .select()
    .from(stockLedger)
    .where(and(eq(stockLedger.businessId, businessId), eq(stockLedger.refType, doc.refType), eq(stockLedger.refId, doc.refId)));
  for (const entry of stockRows) {
    await tx.insert(stockLedger).values({
      businessId,
      warehouseId: entry.warehouseId,
      itemId: entry.itemId,
      changeQty: -entry.changeQty,
      valueDelta: -entry.valueDelta,
      reason: doc.stockReason,
      ...reversalOf(businessId, entry.id),
      adjustmentReason: entry.adjustmentReason,
      batchId: entry.batchId,
    });
  }

  const khataRows = await tx
    .select()
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.businessId, businessId),
        inArray(ledgerEvents.refType, doc.khataRefTypes ?? [doc.refType]),
        eq(ledgerEvents.refId, doc.refId),
      ),
    );
  for (const event of khataRows) {
    await tx.insert(ledgerEvents).values({
      businessId,
      partyId: event.partyId,
      amountDelta: -event.amountDelta,
      ...reversalOf(businessId, event.id),
    });
  }

  const moneyRows = await tx
    .select()
    .from(accountLedger)
    .where(
      and(eq(accountLedger.businessId, businessId), eq(accountLedger.refType, doc.refType), eq(accountLedger.refId, doc.refId)),
    );
  for (const entry of moneyRows) {
    await tx.insert(accountLedger).values({
      businessId,
      accountId: entry.accountId,
      amountDelta: -entry.amountDelta,
      reason: doc.moneyReason,
      ...reversalOf(businessId, entry.id),
    });
  }

  await reverseJournal(tx, { businessId, date: "original", refTypes: [doc.refType], refId: doc.refId });
}
