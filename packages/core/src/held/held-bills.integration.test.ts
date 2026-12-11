import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { holdBill, listHeldBills, takeHeldBill, discardHeldBill, MAX_HELD_BILLS } from "./held-bills";
import { insertRow } from "../lib/db";

describe("held bills (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  const cart = { "pos.lines": [{ itemId: "i1", qty: 2 }], "pos.party": null };
  const hold = (over: Partial<Parameters<typeof holdBill>[2]> = {}) =>
    holdBill(db, { businessId, userName: "Sara" }, { screen: "pos", partyName: "Ali", itemCount: 2, total: 40000, data: cart, ...over });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
  });

  it("holds carts per screen, oldest first, and resumes one exactly once", async () => {
    const first = await hold();
    const second = await hold({ partyName: null });
    await hold({ screen: "sale" });
    expect((await listHeldBills(db, businessId, "pos")).map((b) => b.id)).toEqual([first.id, second.id]);
    expect(first).toMatchObject({ partyName: "Ali", itemCount: 2, total: 40000, heldByName: "Sara" });

    expect(await takeHeldBill(db, businessId, first.id)).toEqual({ screen: "pos", data: cart });
    await expect(takeHeldBill(db, businessId, first.id)).rejects.toThrow("already resumed");
    expect((await listHeldBills(db, businessId, "pos")).map((b) => b.id)).toEqual([second.id]);
  });

  it("discards, refuses empty carts, other businesses, and more than the cap", async () => {
    const bill = await hold();
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(takeHeldBill(db, other, bill.id)).rejects.toThrow("already resumed");
    expect((await discardHeldBill(db, businessId, bill.id)).id).toBe(bill.id);
    await expect(discardHeldBill(db, businessId, bill.id)).rejects.toThrow("already resumed");
    await expect(hold({ itemCount: 0 })).rejects.toThrow("Add an item");
    for (let i = 0; i < MAX_HELD_BILLS; i++) await hold();
    await expect(hold()).rejects.toThrow(`already ${MAX_HELD_BILLS} held bills`);
  });
});
