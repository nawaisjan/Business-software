import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  auditLog,
  businesses,
  deletions,
  expenses,
  journalEntries,
  journalLines,
  moneyEntries,
  purchaseReturns,
  purchases,
  saleReturns,
  sales,
  type DbClient,
} from "@business-suite/db";
import { insertRow, withTransaction } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { postJournal } from "./post-journal";

/**
 * One-time fix (plans/research/bills.md "Fix: deleted bills left Home and the reports"): before
 * 2026-12-13 a delete's undo was dated the day of the delete, so a bill made one day and deleted
 * the next counted + then −. Deletes are now dated like what they undo; this moves the old ones.
 *
 * The books are append-only, so nothing is changed: each old undo gets two correcting entries, one
 * taking it back out of the delete day and one putting it on the original's date. Ids are fixed, so
 * every till (and the server) makes the same entries and sync merges them; running again does
 * nothing. Skipped when either day is in a closed month. Only deletes move: a bounced cheque, an
 * edited khata payment and an undone manual entry really happened later and stay.
 */

/** Documents whose undo is a delete when the document is marked deleted, by the refType of their entries. */
const DELETED_DOCUMENTS = {
  sale: sales,
  sale_payment: sales,
  purchase: purchases,
  sale_return: saleReturns,
  purchase_return: purchaseReturns,
  expense: expenses,
  money_entry: moneyEntries,
} as const;
/** Stock in/out: every undo of one is a delete (from the Stock page or the toast). */
const ALWAYS_DELETES = ["adjustment"];
/** A khata payment's undo is a delete only when it was recorded as one (otherwise it was an edit). */
const RECORDED_DELETES = { party_payment: "party_payment" } as const;

const REF_TYPES = [...Object.keys(DELETED_DOCUMENTS), ...ALWAYS_DELETES, ...Object.keys(RECORDED_DELETES)];
const MEMO = "Moved to its own date (deleted before 2026-12-13)";

interface OldUndo {
  id: string;
  date: number;
  refId: string | null;
  branchId: string | null;
  originalId: string;
  originalDate: number;
  originalRefType: string;
  originalRefId: string | null;
}

async function isDelete(db: DbClient, businessId: string, u: OldUndo): Promise<boolean> {
  if (!u.originalRefId) return false;
  if (ALWAYS_DELETES.includes(u.originalRefType)) return true;
  if (u.originalRefType in RECORDED_DELETES) {
    const kind = RECORDED_DELETES[u.originalRefType as keyof typeof RECORDED_DELETES];
    const [d] = await db
      .select({ id: deletions.id })
      .from(deletions)
      .where(and(eq(deletions.businessId, businessId), eq(deletions.kind, kind), eq(deletions.refId, u.originalRefId)));
    return !!d;
  }
  const table = DELETED_DOCUMENTS[u.originalRefType as keyof typeof DELETED_DOCUMENTS];
  const [doc] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.businessId, businessId), eq(table.id, u.originalRefId), isNotNull(table.voidedAt)));
  return !!doc;
}

/** Moves one shop's old delete undos to their originals' dates; returns how many moved (`dryRun`: would move). */
export async function redateOldDeletes(db: DbClient, businessId: string, options: { dryRun?: boolean } = {}): Promise<number> {
  return withTransaction(db, async (tx) => {
    const original = alias(journalEntries, "original");
    const undos: OldUndo[] = await tx
      .select({
        id: journalEntries.id,
        date: journalEntries.date,
        refId: journalEntries.refId,
        branchId: journalEntries.branchId,
        originalId: original.id,
        originalDate: original.date,
        originalRefType: original.refType,
        originalRefId: original.refId,
      })
      .from(journalEntries)
      .innerJoin(original, eq(original.id, journalEntries.reversesId))
      .where(
        and(
          eq(journalEntries.businessId, businessId),
          eq(journalEntries.refType, "reversal"),
          inArray(original.refType, REF_TYPES),
          ne(journalEntries.date, original.date),
        ),
      )
      .orderBy(asc(journalEntries.date), asc(journalEntries.id));
    if (!undos.length) return 0;

    const [business] = await tx
      .select({ closedThrough: businesses.booksClosedThrough })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    const closed = (date: number) => business?.closedThrough != null && date <= business.closedThrough;
    const moved: string[] = [];
    for (const u of undos) {
      if (closed(u.date) || closed(u.originalDate)) continue;
      const outKey = `redate:${u.id}:out`;
      const [done] = await tx
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(eq(journalEntries.id, fixedId("journal-fix", businessId, outKey)));
      if (done || !(await isDelete(tx, businessId, u))) continue;
      moved.push(u.id);
      if (options.dryRun) continue;

      const lines = await tx
        .select({ ledgerAccountId: journalLines.ledgerAccountId, partyId: journalLines.partyId, amount: journalLines.amount })
        .from(journalLines)
        .where(eq(journalLines.entryId, u.id))
        .orderBy(asc(journalLines.position));
      const entry = (date: number, reversesId: string, sign: 1 | -1, key: string) =>
        postJournal(tx, {
          businessId,
          date,
          refType: "reversal",
          refId: u.refId,
          reversesId,
          memo: MEMO,
          branchId: u.branchId,
          fixedKey: key,
          lines: lines.map((l) => ({
            account: { ledgerAccountId: l.ledgerAccountId },
            partyId: l.partyId,
            amount: sign * l.amount,
          })),
        });
      // Out of the delete day (undoing the old undo), then onto the original's own date.
      await entry(u.date, u.id, -1, outKey);
      await entry(u.originalDate, u.originalId, 1, `redate:${u.id}:in`);
    }
    if (moved.length && !options.dryRun)
      await insertRow(tx, auditLog, {
        id: fixedId("audit", businessId, `books-redate:${moved.join(",")}`),
        businessId,
        action: "books.redateDeletes",
        entityType: "journal_entry",
        summary: `Moved ${moved.length} deleted ${moved.length === 1 ? "entry" : "entries"} to ${moved.length === 1 ? "its" : "their"} own date in the books`,
        details: JSON.stringify({ undoEntries: moved }),
      });
    return moved.length;
  });
}

/** The fix for every shop on this database (desktop and server start): shops with something moved (or to move, `dryRun`). */
export async function redateOldDeletesForAllBusinesses(
  db: DbClient,
  options: { dryRun?: boolean } = {},
): Promise<Record<string, number>> {
  const results: Record<string, number> = {};
  for (const b of await db
    .select({ id: businesses.id })
    .from(businesses)
    .orderBy(asc(businesses.createdAt), asc(businesses.id))) {
    const moved = await redateOldDeletes(db, b.id, options);
    if (moved) results[b.id] = moved;
  }
  return results;
}
