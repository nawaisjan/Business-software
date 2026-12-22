import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accounts, businesses, items, parties, warehouses } from "@business-suite/db/schema";
import { now, setClock } from "@business-suite/types";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "./db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";

/**
 * A till whose computer clock is wrong, once the server has answered (plans/research/computer-clock.md):
 * here `Date.now()` plays the wrong computer clock and `now()` the right time.
 */
const YEAR = 365 * 86_400_000;

describe("bill dates with a wrong computer clock (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashAccountId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" }))!.id;
    itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 }))!.id;
    partyId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
  });
  afterEach(() => setClock(0, false));

  const sell = (date: number) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: 500, receivingAccountId: cashAccountId },
      { partyId, date, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" },
    );

  it("saves a bill dated by the right time when the computer is a year behind", async () => {
    setClock(YEAR);
    const sale = await sell(now());
    expect(sale.date - Date.now()).toBeGreaterThan(YEAR - 60_000);
  });

  it("dates a void by the right time, not the computer's", async () => {
    setClock(YEAR);
    const sale = await sell(now());
    const before = now();
    const voided = await voidSale(db, { businessId }, sale.id);
    expect(voided.voidedAt).toBeGreaterThanOrEqual(before);
  });

  it("refuses the computer's date when the computer is a year ahead", async () => {
    setClock(-YEAR);
    await expect(sell(Date.now())).rejects.toThrow("can't be dated in the future");
    const sale = await sell(now());
    expect(Date.now() - sale.date).toBeGreaterThan(YEAR - 60_000);
  });

  it("still takes a date the user picked in the past", async () => {
    setClock(YEAR);
    const lastMonth = now() - 30 * 86_400_000;
    const sale = await sell(lastMonth);
    expect(sale.date).toBe(lastMonth);
  });
});
