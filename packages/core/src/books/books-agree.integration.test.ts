import { describe, it, expect } from "vitest";
import { busyDay } from "../test-utils/busy-day";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { sales } from "@business-suite/db/schema";
import { booked, forgetBooks } from "../test-utils/books";
import { checkBooks, postHistoryToBooks } from "./post-history";
import { getTrialBalance } from "./trial-balance";

const balances = async (db: Parameters<typeof getTrialBalance>[0], businessId: string) =>
  Object.fromEntries((await getTrialBalance(db, businessId)).map((r) => [r.name, r.balance]));

describe("the books agree with the khata, cash/bank and stock (integration)", () => {
  it("after a busy day of every kind of event, the books balance and match every ledger", async () => {
    const { db, businessId } = await busyDay();
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("a shop's history put into the books afterwards gives the same books as posting live; running it again adds nothing", async () => {
    const { db, businessId } = await busyDay();
    const live = await balances(db, businessId);
    await forgetBooks(db);
    expect((await checkBooks(db, businessId))[0]).toMatch(/ledger rows aren't in the books yet/);

    const result = await postHistoryToBooks(db, businessId);
    expect(result.leftover).toEqual([]);
    expect(result.entries).toBeGreaterThan(20);
    expect(await checkBooks(db, businessId)).toEqual([]);
    expect(await balances(db, businessId)).toEqual(live);
    expect(await postHistoryToBooks(db, businessId)).toEqual({ entries: 0, leftover: [] });
  });

  it("history: a payment collected on another day gets its own entry on that day", async () => {
    const { db, businessId } = await busyDay();
    const [sale] = await db
      .select()
      .from(sales)
      .where(and(eq(sales.businessId, businessId), isNotNull(sales.partyId), isNull(sales.voidedAt)))
      .limit(1);
    const paidOn = (await booked(db, "sale_payment", sale!.id)).dates;
    expect(paidOn).toHaveLength(1);
    await forgetBooks(db);
    await postHistoryToBooks(db, businessId);
    expect((await booked(db, "sale_payment", sale!.id)).dates).toEqual(paidOn);
    expect((await booked(db, "sale", sale!.id)).dates).toEqual([sale!.date]);
  });
});
