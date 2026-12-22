import { and, desc, eq, gt, lte } from "drizzle-orm";
import { businesses, journalEntries, type DbClient } from "@business-suite/db";
import { updateRow } from "../lib/db";
import { dayLabel } from "../lib/day-label";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import { updateBooksSettingsSchema, type UpdateBooksSettingsInput } from "../validation/books.schema";
import { now } from "@business-suite/types";

/**
 * Settings → Books (plans/research/accounting.md, step 7): the accountant tools switch and the
 * month lock. A day can be closed only once it is over; reopening needs a reason.
 */
export async function updateBooksSettings(
  db: DbClient,
  businessId: string,
  rawInput: UpdateBooksSettingsInput,
): Promise<BusinessProfile> {
  const input = updateBooksSettingsSchema.parse(rawInput);
  const [before] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (!before) throw new Error("Business not found");
  const today = now();
  if (input.closedThrough != null && input.closedThrough >= today)
    throw new Error("Only days that are over can be closed. Choose yesterday or earlier.");
  const reopens = before.booksClosedThrough != null && (input.closedThrough ?? 0) < before.booksClosedThrough;
  if (reopens && !input.reason) throw new Error("Say why the closed month is being reopened.");
  const moved = input.closedThrough !== before.booksClosedThrough;
  const business = await updateRow(db, businesses, businessId, {
    accountantTools: input.accountantTools,
    booksClosedThrough: input.closedThrough,
    booksClosedAt: moved ? (input.closedThrough == null ? null : today) : before.booksClosedAt,
  });
  if (!business) throw new Error("Business not found");
  return toBusinessProfile(business);
}

/** Refuses an entry dated in a closed month (called by postJournal, the one door into the books). */
export async function assertBooksOpen(
  db: DbClient,
  businessId: string,
  date: number,
  refusal: (closedThrough: string) => string = (day) =>
    `The books are closed up to ${day}. Use a later date, or ask the owner to reopen the month in Settings → Books.`,
): Promise<void> {
  const [business] = await db
    .select({ closedThrough: businesses.booksClosedThrough })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (business?.closedThrough != null && date <= business.closedThrough)
    throw new Error(refusal(dayLabel(business.closedThrough)));
}

/** The books' date for undoing something dated `date` as if it never was: its own, or today once its month is closed. */
export async function undoDate(db: DbClient, businessId: string, date: number): Promise<number> {
  const [business] = await db
    .select({ closedThrough: businesses.booksClosedThrough })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  return date <= (business?.closedThrough ?? -Infinity) ? now() : date;
}

/** Entries dated in the closed months but added after closing (a till that was offline): newest first. */
export async function entriesAfterClosing(db: DbClient, businessId: string): Promise<string[]> {
  const [business] = await db
    .select({ through: businesses.booksClosedThrough, at: businesses.booksClosedAt })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (business?.through == null || business.at == null) return [];
  const rows = await db
    .select({ id: journalEntries.id })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.businessId, businessId),
        lte(journalEntries.date, business.through),
        gt(journalEntries.createdAt, business.at),
      ),
    )
    .orderBy(desc(journalEntries.createdAt));
  return rows.map((r) => r.id);
}
