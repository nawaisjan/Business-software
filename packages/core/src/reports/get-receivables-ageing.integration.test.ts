import { describe, it, expect, beforeEach } from "vitest";
import { businesses, parties, ledgerEvents } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { ageOpenAmounts, getReceivablesAgeing } from "./get-receivables-ageing";
import { creditLimitExcess } from "../ledger/credit-limit";
import { insertRow } from "../lib/db";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const daysAgo = (d: number) => NOW - d * DAY;

describe("ageOpenAmounts (FIFO)", () => {
  it("payments clear the oldest amounts first", async () => {
    expect(ageOpenAmounts([{ amount: 100, at: 1 }, { amount: 200, at: 2 }, { amount: -150, at: 3 }])).toEqual([{ amount: 150, at: 2 }]);
  });
  it("an advance paid before a bill covers that bill", async () => {
    expect(ageOpenAmounts([{ amount: -100, at: 1 }, { amount: 300, at: 2 }])).toEqual([{ amount: 200, at: 2 }]);
  });
  it("fully paid or in advance leaves nothing open", async () => {
    expect(ageOpenAmounts([{ amount: 100, at: 1 }, { amount: -100, at: 2 }])).toEqual([]);
    expect(ageOpenAmounts([{ amount: 100, at: 1 }, { amount: -250, at: 2 }])).toEqual([]);
  });
  it("order of rows in the input doesn't matter", async () => {
    expect(ageOpenAmounts([{ amount: -150, at: 3 }, { amount: 200, at: 2 }, { amount: 100, at: 1 }])).toEqual([{ amount: 150, at: 2 }]);
  });
});

describe("creditLimitExcess", () => {
  it("is 0 without a limit, without new credit, or within the limit", async () => {
    expect(creditLimitExcess(90_000, 50_000, null)).toBe(0);
    expect(creditLimitExcess(200_000, 0, 100_000)).toBe(0);
    expect(creditLimitExcess(40_000, 60_000, 100_000)).toBe(0);
  });
  it("is the amount over the limit", async () => {
    expect(creditLimitExcess(80_000, 50_000, 100_000)).toBe(30_000);
    expect(creditLimitExcess(-20_000, 150_000, 100_000)).toBe(30_000);
  });
});

describe("getReceivablesAgeing (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  const addParty = async (name: string, extra: Partial<typeof parties.$inferInsert> = {}) =>
    (await insertRow(db, parties, { businessId, name, type: "customer", ...extra }))!.id;
  const entry = (partyId: string, amountDelta: number, createdAt: number) =>
    db.insert(ledgerEvents).values({ businessId, partyId, amountDelta, refType: "sale", createdAt });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store", defaultCreditDays: 30 }))!.id;
  });

  it("buckets what's still owed by age and works out overdue from credit days", async () => {
    const ali = await addParty("Ali", { creditLimit: 500_000 });
    await entry(ali, 100_000, daysAgo(100)); // 90+
    await entry(ali, 50_000, daysAgo(45)); // 31-60
    await entry(ali, 20_000, daysAgo(5)); // 0-30
    await entry(ali, -60_000, daysAgo(2)); // clears 600 of the oldest
    const { rows, totals } = await getReceivablesAgeing(db, businessId, { asOf: NOW });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Ali", balance: 110_000, buckets: [20_000, 50_000, 0, 40_000], overdue: 90_000, creditDays: 30, creditLimit: 500_000, oldestOpenAt: daysAgo(100) });
    expect(totals).toEqual({ balance: 110_000, buckets: [20_000, 50_000, 0, 40_000], overdue: 90_000 });
  });

  it("uses the customer's own credit days over the shop default; 0 days = due at once", async () => {
    const long = await addParty("Long terms", { creditDays: 60 });
    const now = await addParty("Cash terms", { creditDays: 0 });
    await entry(long, 10_000, daysAgo(45));
    await entry(now, 10_000, daysAgo(1));
    const rows = (await getReceivablesAgeing(db, businessId, { asOf: NOW })).rows;
    expect(rows.find((r) => r.name === "Long terms")!.overdue).toBe(0);
    expect(rows.find((r) => r.name === "Cash terms")!.overdue).toBe(10_000);
  });

  it("leaves out settled parties and those we owe; sorts most overdue first", async () => {
    const settled = await addParty("Settled");
    await entry(settled, 10_000, daysAgo(40));
    await entry(settled, -10_000, daysAgo(1));
    const supplier = await addParty("Supplier", { type: "supplier" });
    await entry(supplier, -50_000, daysAgo(40));
    const fresh = await addParty("Fresh");
    await entry(fresh, 90_000, daysAgo(3));
    const old = await addParty("Old");
    await entry(old, 10_000, daysAgo(70));
    expect((await getReceivablesAgeing(db, businessId, { asOf: NOW })).rows.map((r) => r.name)).toEqual(["Old", "Fresh"]);
  });

  it("narrows to one party and never mixes businesses", async () => {
    const a = await addParty("A");
    await entry(a, 10_000, daysAgo(1));
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    expect((await getReceivablesAgeing(db, businessId, { partyId: a, asOf: NOW })).rows.map((r) => r.name)).toEqual(["A"]);
    expect((await getReceivablesAgeing(db, other, { partyId: a, asOf: NOW })).rows).toEqual([]);
  });
});
