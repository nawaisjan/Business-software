import { and, desc, eq, inArray } from "drizzle-orm";
import { accountLedger, accounts, deletions, ledgerEvents, users, type DbClient } from "@business-suite/db";
import type { DeletedInfo } from "../deletions/deletions";

export interface DeletedPartyPayment {
  /** The payment's khata row. */
  id: string;
  date: number;
  /** Signed like the khata: < 0 = you got money, > 0 = you gave it. */
  amountDelta: number;
  accountId: string | null;
  accountName: string | null;
  note: string | null;
  /** Paisa of settlement discount that went with it (0 = none). */
  discount: number;
  deletedAt: number;
  deleted: DeletedInfo;
}

/**
 * A customer's or supplier's deleted You gave / You got (plans/research/bills.md "Deleted bills"),
 * newest delete first, with who deleted each and why. They no longer show in the khata itself.
 */
export async function listDeletedPartyPayments(
  db: DbClient,
  input: { businessId: string; partyId: string },
): Promise<DeletedPartyPayment[]> {
  const rows = await db
    .select({
      id: ledgerEvents.id,
      date: ledgerEvents.createdAt,
      amountDelta: ledgerEvents.amountDelta,
      accountId: accountLedger.accountId,
      accountName: accounts.name,
      note: ledgerEvents.note,
      deletedAt: deletions.createdAt,
      byName: users.name,
      reason: deletions.reason,
      deleteNote: deletions.note,
      remadeAsId: deletions.remadeAsId,
    })
    .from(deletions)
    .innerJoin(ledgerEvents, eq(ledgerEvents.id, deletions.refId))
    .leftJoin(accountLedger, and(eq(accountLedger.refType, "payment"), eq(accountLedger.refId, ledgerEvents.id)))
    .leftJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .leftJoin(users, eq(users.id, deletions.deletedBy))
    .where(
      and(
        eq(deletions.businessId, input.businessId),
        eq(deletions.kind, "party_payment"),
        eq(ledgerEvents.partyId, input.partyId),
      ),
    )
    .orderBy(desc(deletions.createdAt));
  const ids = rows.map((r) => r.id);
  const discounts = ids.length
    ? await db
        .select({ refId: ledgerEvents.refId, amountDelta: ledgerEvents.amountDelta })
        .from(ledgerEvents)
        .where(
          and(
            eq(ledgerEvents.businessId, input.businessId),
            eq(ledgerEvents.refType, "settlement_discount"),
            inArray(ledgerEvents.refId, ids),
          ),
        )
    : [];
  const discountOf = new Map(discounts.map((d) => [d.refId, Math.abs(d.amountDelta)]));
  return rows.map(({ byName, reason, deleteNote, remadeAsId, ...r }) => ({
    ...r,
    discount: discountOf.get(r.id) ?? 0,
    deleted: { byName, reason, note: deleteNote, remadeAsId },
  }));
}
