import { eq } from "drizzle-orm";
import { businesses, parties } from "@business-suite/db";
import type { Db } from "./db";
import { now } from "@business-suite/types";

/** A few minutes' grace for a till whose clock runs slightly ahead. */
const CLOCK_SLACK_MS = 5 * 60_000;

/** A sale or purchase can be dated today or earlier (an old bill entered late), never in the future. */
export function checkBillDate(date: number) {
  if (date > now() + CLOCK_SLACK_MS) throw new Error("A bill can't be dated in the future.");
}

export const DAY = 86_400_000;

/**
 * When an unpaid khata bill is due: the date chosen on the bill (start of that day), else the
 * bill date plus the customer's credit days (or the shop's default). Never before the bill's day.
 */
export async function billDueDate(
  tx: Db,
  businessId: string,
  partyId: string,
  date: number,
  chosen?: number | null,
): Promise<number> {
  if (chosen != null) {
    if (chosen + DAY <= date) throw new Error("The due date can't be before the bill date.");
    return chosen;
  }
  const [party] = await tx.select({ days: parties.creditDays }).from(parties).where(eq(parties.id, partyId));
  const [shop] = await tx.select({ days: businesses.defaultCreditDays }).from(businesses).where(eq(businesses.id, businessId));
  return date + (party?.days ?? shop?.days ?? 30) * DAY;
}
