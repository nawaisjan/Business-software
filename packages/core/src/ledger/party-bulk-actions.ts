import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { ledgerEvents, parties, type DbClient } from "@business-suite/db";
import { partyIdsSchema, setPartiesDetailsSchema, type SetPartiesDetailsInput } from "../validation/party.schema";
import { withTransaction } from "../lib/db";

export interface DeletePartiesResult {
  /** The parties now deleted. */
  deleted: { id: string; name: string }[];
  /** Left as they were: their khata isn't settled (paisa; + = they owe us). */
  withBalance: { id: string; name: string; balance: number }[];
}

const own = (businessId: string, ids: string[]) => and(eq(parties.businessId, businessId), inArray(parties.id, ids));

/**
 * Customers/Suppliers → Delete (plans/research/khata.md). Hides them from the lists, pickers and import
 * matching; old bills and their khata history keep them, and Restore brings them back. Only a settled
 * khata (balance 0) can go: otherwise money owed would vanish from the lists and the totals.
 */
export async function deleteParties(db: DbClient, ctx: { businessId: string }, rawIds: string[]): Promise<DeletePartiesResult> {
  const ids = partyIdsSchema.parse(rawIds);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: parties.id, name: parties.name, balance: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)` })
      .from(parties)
      .leftJoin(ledgerEvents, eq(ledgerEvents.partyId, parties.id))
      .where(and(own(ctx.businessId, ids), isNull(parties.deletedAt)))
      .groupBy(parties.id, parties.name);
    const withBalance = rows.filter((r) => Number(r.balance) !== 0).map((r) => ({ ...r, balance: Number(r.balance) }));
    const deleted = rows.filter((r) => Number(r.balance) === 0).map((r) => ({ id: r.id, name: r.name }));
    if (deleted.length > 0)
      await tx
        .update(parties)
        .set({ deletedAt: Date.now() })
        .where(
          own(
            ctx.businessId,
            deleted.map((d) => d.id),
          ),
        );
    return { deleted, withBalance };
  });
}

/** Brings deleted customers/suppliers back. Returns how many were restored. */
export async function restoreParties(db: DbClient, ctx: { businessId: string }, rawIds: string[]): Promise<number> {
  const ids = partyIdsSchema.parse(rawIds);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(and(own(ctx.businessId, ids), isNotNull(parties.deletedAt)));
    if (rows.length > 0)
      await tx
        .update(parties)
        .set({ deletedAt: null })
        .where(
          own(
            ctx.businessId,
            rows.map((r) => r.id),
          ),
        );
    return rows.length;
  });
}

/** Customers/Suppliers → select → Set area, or reminders on/off. Returns how many changed. */
export async function setPartiesDetails(db: DbClient, ctx: { businessId: string }, rawInput: SetPartiesDetailsInput): Promise<number> {
  const input = setPartiesDetailsSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(and(own(ctx.businessId, input.partyIds), isNull(parties.deletedAt)));
    if (rows.length === 0) return 0;
    await tx
      .update(parties)
      .set({
        ...(input.area !== undefined && { area: input.area || null }),
        ...(input.remindersOff !== undefined && { remindersOff: input.remindersOff }),
      })
      .where(
        own(
          ctx.businessId,
          rows.map((r) => r.id),
        ),
      );
    return rows.length;
  });
}
