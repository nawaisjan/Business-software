import { and, asc, eq, sql } from "drizzle-orm";
import { heldBills, type DbClient } from "@business-suite/db";
import { z } from "zod";
import { withTransaction, insertRow } from "../lib/db";

export const HELD_SCREENS = ["sale", "pos"] as const;
export type HeldScreen = (typeof HELD_SCREENS)[number];
export const MAX_HELD_BILLS = 50;
export const MAX_HELD_BILL_BYTES = 256 * 1024;

export const holdBillSchema = z.object({
  screen: z.enum(HELD_SCREENS),
  partyName: z.string().trim().max(120).nullable().optional(),
  itemCount: z.number().int().positive("Add an item before holding the bill"),
  /** Paisa. */
  total: z.number().int().nonnegative(),
  /** The screen's draft values. */
  data: z.record(z.unknown()),
});
export type HoldBillInput = z.infer<typeof holdBillSchema>;

export interface HeldBillSummary {
  id: string;
  screen: HeldScreen;
  partyName: string | null;
  itemCount: number;
  total: number;
  heldByName: string | null;
  createdAt: number;
}

export interface HoldContext {
  businessId: string;
  userId?: string;
  userName?: string;
}

/** Parks a cart. Refused when the shop already has MAX_HELD_BILLS or the cart is oversized. */
export async function holdBill(db: DbClient, ctx: HoldContext, rawInput: HoldBillInput): Promise<HeldBillSummary> {
  const input = holdBillSchema.parse(rawInput);
  const data = JSON.stringify(input.data);
  if (data.length > MAX_HELD_BILL_BYTES) throw new Error("This bill is too large to hold.");

  return withTransaction(db, async (tx) => {
    const count = (await tx.select({ n: sql<number>`COUNT(*)` }).from(heldBills).where(eq(heldBills.businessId, ctx.businessId)))[0]?.n ?? 0;
    if (count >= MAX_HELD_BILLS) throw new Error(`There are already ${MAX_HELD_BILLS} held bills. Finish or discard some first.`);
    const row = await insertRow(tx, heldBills, {
        businessId: ctx.businessId,
        screen: input.screen,
        partyName: input.partyName || null,
        itemCount: input.itemCount,
        total: input.total,
        data,
        heldBy: ctx.userId,
        heldByName: ctx.userName,
      });
    return toSummary(row);
  });
}

/** Held bills for one screen, oldest first (served in order). */
export async function listHeldBills(db: DbClient, businessId: string, screen: HeldScreen): Promise<HeldBillSummary[]> {
  return (await db
    .select()
    .from(heldBills)
    .where(and(eq(heldBills.businessId, businessId), eq(heldBills.screen, screen)))
    .orderBy(asc(heldBills.createdAt))
    )
    .map(toSummary);
}

/**
 * Takes a held bill back to resume it: returns its draft values and removes it, in one
 * transaction — two tills can't both take the same bill.
 */
export async function takeHeldBill(db: DbClient, businessId: string, heldBillId: string): Promise<{ screen: HeldScreen; data: Record<string, unknown> }> {
  return withTransaction(db, async (tx) => {
    const row = (await tx.select().from(heldBills).where(and(eq(heldBills.id, heldBillId), eq(heldBills.businessId, businessId))))[0];
    if (!row) throw new Error("This held bill was already resumed or discarded.");
    await tx.delete(heldBills).where(eq(heldBills.id, heldBillId));
    return { screen: row.screen as HeldScreen, data: JSON.parse(row.data) as Record<string, unknown> };
  });
}

/** Discards a held bill (the caller audits it). Returns what was discarded. */
export async function discardHeldBill(db: DbClient, businessId: string, heldBillId: string): Promise<HeldBillSummary> {
  return withTransaction(db, async (tx) => {
    const row = (await tx.select().from(heldBills).where(and(eq(heldBills.id, heldBillId), eq(heldBills.businessId, businessId))))[0];
    if (!row) throw new Error("This held bill was already resumed or discarded.");
    await tx.delete(heldBills).where(eq(heldBills.id, heldBillId));
    return toSummary(row);
  });
}

function toSummary(row: typeof heldBills.$inferSelect): HeldBillSummary {
  return {
    id: row.id,
    screen: row.screen as HeldScreen,
    partyName: row.partyName,
    itemCount: row.itemCount,
    total: row.total,
    heldByName: row.heldByName,
    createdAt: row.createdAt,
  };
}
