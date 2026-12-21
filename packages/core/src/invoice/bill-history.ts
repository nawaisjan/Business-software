import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  accountLedger,
  accounts,
  auditLog,
  deletions,
  journalEntries,
  journalLines,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  users,
  type DbClient,
} from "@business-suite/db";
import { getBillSettlement } from "../ledger/bill-matching";

/** One thing that happened to a bill, for its "History" (plans/research/bills.md). Amounts in paisa. */
export type BillHistoryEvent =
  | { kind: "created"; at: number; by: string | null; amount: number }
  /** This bill is the edited version of `number`. */
  | { kind: "replaces"; at: number; by: string | null; number: string; saleId: string }
  | { kind: "payment"; at: number; by: string | null; amount: number; account: string }
  | { kind: "return"; at: number; by: string | null; amount: number; number: string }
  | { kind: "returnDeleted"; at: number; by: string | null; number: string }
  /** Edited: this bill was cancelled and `number` saved in its place (number unknown on very old edits). */
  | { kind: "edited"; at: number; by: string | null; number: string | null; saleId: string | null }
  | { kind: "voided"; at: number; by: string | null }
  /** Settled by khata money: a payment linked to this bill, or settling the oldest bills first. */
  | { kind: "khata"; at: number; by: null; amount: number; linked: boolean };

export interface BillHistoryInput {
  businessId: string;
  kind: "sale" | "purchase";
  id: string;
}

/** Names of the people who did things, by user id. */
async function namesOf(db: DbClient, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * Everything that happened to one sale or purchase, newest first: created (and, for an edited
 * sale, the bill it replaces), payments taken later, returns against it, and a void or edit.
 * Built from the records themselves (who comes from the rows; a void's from the activity log).
 * Null when the bill isn't this shop's.
 */
export async function getBillHistory(db: DbClient, input: BillHistoryInput): Promise<BillHistoryEvent[] | null> {
  const table = input.kind === "sale" ? sales : purchases;
  const [bill] = await db
    .select({ partyId: table.partyId })
    .from(table)
    .where(and(eq(table.id, input.id), eq(table.businessId, input.businessId)));
  if (!bill) return null;
  const events =
    input.kind === "sale"
      ? await saleHistory(db, input.businessId, input.id)
      : await purchaseHistory(db, input.businessId, input.id);
  if (!events || !bill.partyId) return events;
  const { fromKhata } = await getBillSettlement(db, input.businessId, { kind: input.kind, id: input.id, partyId: bill.partyId });
  // Already newest first: a stable sort keeps same-moment steps in their order.
  return [...events, ...fromKhata.map((k): BillHistoryEvent => ({ kind: "khata", by: null, ...k }))].sort((a, b) => b.at - a.at);
}

async function saleHistory(db: DbClient, businessId: string, saleId: string): Promise<BillHistoryEvent[] | null> {
  const [sale] = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.businessId, businessId)));
  if (!sale) return null;

  // Payments taken after the sale: their own journal entries (the counter's tenders are part of "created").
  const payments = await db
    .select({
      at: journalEntries.createdAt,
      by: journalEntries.createdBy,
      amount: accountLedger.amountDelta,
      account: accounts.name,
    })
    .from(journalEntries)
    .innerJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
    .innerJoin(accountLedger, eq(accountLedger.id, journalLines.sourceRowId))
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .where(
      and(
        eq(journalEntries.businessId, businessId),
        eq(journalEntries.refType, "sale_payment"),
        eq(journalEntries.refId, saleId),
        isNull(journalEntries.reversesId),
      ),
    );
  const returns = await withDeleter(
    db,
    businessId,
    "sale_return",
    await db
      .select({
        id: saleReturns.id,
        at: saleReturns.createdAt,
        by: saleReturns.createdBy,
        amount: saleReturns.total,
        number: saleReturns.returnNumber,
        voidedAt: saleReturns.voidedAt,
      })
      .from(saleReturns)
      .where(and(eq(saleReturns.businessId, businessId), eq(saleReturns.saleId, saleId))),
  );
  // The bill this one replaces, and the one that replaced it.
  const replaced = sale.replacesSaleId
    ? (
        await db
          .select({ number: sales.invoiceNumber })
          .from(sales)
          .where(and(eq(sales.businessId, businessId), eq(sales.id, sale.replacesSaleId)))
      )[0]
    : undefined;
  const replacement = (
    await db
      .select({ id: sales.id, number: sales.invoiceNumber })
      .from(sales)
      .where(and(eq(sales.businessId, businessId), eq(sales.replacesSaleId, saleId)))
      // Edited on two devices offline: the one still standing.
      .orderBy(asc(sql`COALESCE(${sales.voidedAt}, 0)`))
      .limit(1)
  )[0];
  // Who cancelled it (and, on edits from before bills were linked, the new number) is in the activity log.
  const cancelled = sale.voidedAt
    ? (
        await db
          .select({ action: auditLog.action, userName: auditLog.userName, details: auditLog.details })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.businessId, businessId),
              eq(auditLog.entityId, saleId),
              inArray(auditLog.action, ["sale.void", "sale.replace", "fbr.cancel"]),
            ),
          )
          // The delete or edit itself, not a later cancel at FBR of an already deleted bill.
          .orderBy(asc(auditLog.createdAt))
          .limit(1)
      )[0]
    : undefined;

  const names = await namesOf(db, [sale.createdBy, ...payments.map((p) => p.by), ...returns.flatMap((r) => [r.by, r.deletedBy])]);
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  const events: BillHistoryEvent[] = [{ kind: "created", at: sale.createdAt, by: nameOf(sale.createdBy), amount: sale.total }];
  if (sale.replacesSaleId) {
    events.push({
      kind: "replaces",
      at: sale.createdAt,
      by: nameOf(sale.createdBy),
      number: replaced?.number ?? "",
      saleId: sale.replacesSaleId,
    });
  }
  for (const p of payments) events.push({ kind: "payment", at: p.at, by: nameOf(p.by), amount: p.amount, account: p.account });
  events.push(...returns.flatMap((r) => returnEvents(r, nameOf)));
  if (sale.voidedAt) {
    const fromLog = cancelled?.action === "sale.replace" ? parseDetails(cancelled.details) : null;
    const by = cancelled?.userName ?? null;
    if (replacement || fromLog) {
      events.push({
        kind: "edited",
        at: sale.voidedAt,
        by,
        number: replacement?.number ?? (typeof fromLog?.newInvoiceNumber === "string" ? fromLog.newInvoiceNumber : null),
        saleId: replacement?.id ?? (typeof fromLog?.newSaleId === "string" ? fromLog.newSaleId : null),
      });
    } else {
      events.push({ kind: "voided", at: sale.voidedAt, by });
    }
  }
  return newestFirst(events);
}

async function purchaseHistory(db: DbClient, businessId: string, purchaseId: string): Promise<BillHistoryEvent[] | null> {
  const [purchase] = await db
    .select({
      createdAt: purchases.createdAt,
      createdBy: purchases.createdBy,
      total: purchases.total,
      voidedAt: purchases.voidedAt,
    })
    .from(purchases)
    .where(and(eq(purchases.id, purchaseId), eq(purchases.businessId, businessId)));
  if (!purchase) return null;
  const returns = await withDeleter(
    db,
    businessId,
    "purchase_return",
    await db
      .select({
        id: purchaseReturns.id,
        at: purchaseReturns.createdAt,
        by: purchaseReturns.createdBy,
        amount: purchaseReturns.total,
        number: purchaseReturns.returnNumber,
        voidedAt: purchaseReturns.voidedAt,
      })
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.businessId, businessId), eq(purchaseReturns.purchaseId, purchaseId))),
  );
  // Who deleted it is kept with the deletion (plans/research/bills.md "Deleted bills").
  const [deletion] = purchase.voidedAt
    ? await db
        .select({ by: deletions.deletedBy })
        .from(deletions)
        .where(and(eq(deletions.businessId, businessId), eq(deletions.kind, "purchase"), eq(deletions.refId, purchaseId)))
    : [];
  const names = await namesOf(db, [purchase.createdBy, deletion?.by ?? null, ...returns.flatMap((r) => [r.by, r.deletedBy])]);
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  return newestFirst([
    { kind: "created", at: purchase.createdAt, by: nameOf(purchase.createdBy), amount: purchase.total },
    ...returns.flatMap((r) => returnEvents(r, nameOf)),
    ...(purchase.voidedAt ? [{ kind: "voided" as const, at: purchase.voidedAt, by: nameOf(deletion?.by ?? null) }] : []),
  ]);
}

type ReturnRow = { id: string; at: number; by: string | null; amount: number; number: string; voidedAt: number | null };

/** Adds who deleted each deleted return (kept with the deletion). */
async function withDeleter(
  db: DbClient,
  businessId: string,
  kind: "sale_return" | "purchase_return",
  returns: ReturnRow[],
): Promise<(ReturnRow & { deletedBy: string | null })[]> {
  const ids = returns.filter((r) => r.voidedAt).map((r) => r.id);
  const found = ids.length
    ? await db
        .select({ refId: deletions.refId, by: deletions.deletedBy })
        .from(deletions)
        .where(and(eq(deletions.businessId, businessId), eq(deletions.kind, kind), inArray(deletions.refId, ids)))
    : [];
  const by = new Map(found.map((d) => [d.refId, d.by]));
  return returns.map((r) => ({ ...r, deletedBy: by.get(r.id) ?? null }));
}

function returnEvents(
  r: ReturnRow & { deletedBy: string | null },
  nameOf: (id: string | null) => string | null,
): BillHistoryEvent[] {
  const made: BillHistoryEvent = { kind: "return", at: r.at, by: nameOf(r.by), amount: r.amount, number: r.number };
  return r.voidedAt ? [made, { kind: "returnDeleted", at: r.voidedAt, by: nameOf(r.deletedBy), number: r.number }] : [made];
}

function parseDetails(details: string | null): Record<string, unknown> | null {
  try {
    return details ? (JSON.parse(details) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Newest first; at the same moment, later steps first (an edit's "replaces" above its "created"). */
function newestFirst(events: BillHistoryEvent[]): BillHistoryEvent[] {
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.at - a.e.at || b.i - a.i)
    .map(({ e }) => e);
}
