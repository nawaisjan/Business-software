import { and, eq, inArray } from "drizzle-orm";
import { branches, deletions, users, type DbClient } from "@business-suite/db";
import type { DeletedKind, DeleteReason } from "@business-suite/types";
import { assertBooksOpen } from "../books/month-lock";
import { fixedId } from "../lib/fixed-id";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";

/**
 * Deleted entries, one rule everywhere (plans/research/bills.md "Deleted bills"): a delete cancels
 * and keeps the entry, records who and why, and is refused for a closed month or another branch's
 * entry. Sales keep their record on the bill (invoice/void-sale.ts); other entries use `deletions`.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;

export interface DeleteContext {
  businessId: string;
  /** The till's branch: an entry made at another branch is deleted there. */
  branchId?: string;
  /** Who is deleting it. */
  userId?: string;
}

/** Shown on a deleted entry: who deleted it, why, and whether it was made again. */
export interface DeletedInfo {
  byName: string | null;
  reason: DeleteReason | null;
  note: string | null;
  /** "Bring back": the new entry made from this one. */
  remadeAsId: string | null;
}

/** A closed month stays as it was closed (QuickBooks closing date, Xero lock date). */
export function refuseIfClosed(db: Tx, businessId: string, date: number, what: string): Promise<void> {
  return assertBooksOpen(
    db,
    businessId,
    date,
    (day) =>
      `The books are closed up to ${day}, so ${what} can't be deleted or changed. The owner can reopen the month in Settings → Books.`,
  );
}

/** An entry belongs to the branch it was made at: delete it at one of that branch's tills. */
export async function refuseOtherBranch(db: Tx, ctx: DeleteContext, entryBranchId: string | null, what: string): Promise<void> {
  if (!ctx.branchId || !entryBranchId || entryBranchId === ctx.branchId) return;
  const [made] = await db.select({ name: branches.name }).from(branches).where(eq(branches.id, entryBranchId));
  throw new Error(`${what} was made at ${made?.name}. Delete it at a ${made?.name} till.`);
}

/** Records who deleted an entry and why, inside the delete's own transaction. */
export async function recordDeletion(tx: Tx, ctx: DeleteContext, kind: DeletedKind, refId: string, rawWhy: DeleteReasonInput) {
  const why = deleteReasonSchema.parse(rawWhy);
  await tx.insert(deletions).values({
    // The same on every device: an entry deleted on two of them offline has one record after sync.
    id: fixedId("deletion", ctx.businessId, `${kind}:${refId}`),
    businessId: ctx.businessId,
    branchId: ctx.branchId ?? null,
    kind,
    refId,
    reason: why.reason,
    note: why.note || null,
    deletedBy: ctx.userId ?? null,
  });
}

/** "Bring back": links the deleted entry to the new one made from it (once). */
export async function markRemade(tx: Tx, businessId: string, kind: DeletedKind, fromId: string, newId: string): Promise<void> {
  const [from] = await tx
    .select({ id: deletions.id, remadeAsId: deletions.remadeAsId })
    .from(deletions)
    .where(and(eq(deletions.businessId, businessId), eq(deletions.kind, kind), eq(deletions.refId, fromId)));
  if (!from) throw new Error("That deleted entry wasn't found.");
  if (from.remadeAsId) throw new Error("That deleted entry was already made again.");
  await tx.update(deletions).set({ remadeAsId: newId }).where(eq(deletions.id, from.id));
}

/** Who deleted each of these entries and why (entries deleted before this was kept have none). */
export async function deletedInfoFor(
  db: DbClient,
  businessId: string,
  kind: DeletedKind,
  refIds: string[],
): Promise<Map<string, DeletedInfo>> {
  if (refIds.length === 0) return new Map();
  const rows = await db
    .select({
      refId: deletions.refId,
      byName: users.name,
      reason: deletions.reason,
      note: deletions.note,
      remadeAsId: deletions.remadeAsId,
    })
    .from(deletions)
    .leftJoin(users, eq(users.id, deletions.deletedBy))
    .where(and(eq(deletions.businessId, businessId), eq(deletions.kind, kind), inArray(deletions.refId, refIds)));
  return new Map(rows.map(({ refId, ...info }) => [refId, info]));
}

/** A deleted entry's info, or the bare minimum for one deleted before reasons were kept. */
export const deletedInfoOf = (info: Map<string, DeletedInfo>, refId: string): DeletedInfo =>
  info.get(refId) ?? { byName: null, reason: null, note: null, remadeAsId: null };
