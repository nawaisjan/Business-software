import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { runAsWriter } from "@business-suite/db";
import { businesses, warehouses, items, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getAccountBalance } from "../accounts/get-account-balance";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { createExpense } from "../expenses/expenses";
import { openShift, closeShift, getShiftReport, getCurrentShift, listShifts, withoutExpectedCash } from "./shifts";
import { insertRow } from "../lib/db";

describe("shifts (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let bankId: string;
  let itemId: string;
  let n = 0;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashAccountId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "JazzCash", type: "bank" }))!.id;
    itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 }))!.id;
  });
  afterEach(() => vi.useRealTimers());
  const ctx = () => ({ businessId, cashAccountId, userName: "Aslam" });
  const sell = (payments: { accountId: string; amount: number }[], qty = 1) =>
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: `INV-${++n}` },
      { partyId: null, date: Date.now(), items: [{ itemId, qty, unitPrice: 500 }], channel: "pos", payments },
    );
  const cash = () => getAccountBalance(db, { businessId, accountId: cashAccountId });

  it("opening count that differs from the books is posted so cash matches the drawer", async () => {
    const shift = await openShift(db, ctx(), { openingCounted: 2000 });
    expect(shift.openingExpected).toBe(0);
    expect(shift.openingCounted).toBe(200000);
    expect(await cash()).toBe(200000);
    expect((await getCurrentShift(db, businessId))?.id).toBe(shift.id);
  });

  it("refuses a second open shift on the same till, allows one on another till", async () => {
    await openShift(db, ctx(), { openingCounted: 0 });
    await expect(openShift(db, ctx(), { openingCounted: 0 })).rejects.toThrow("already open");
    const tillB = await runAsWriter({ userId: null, deviceCode: "B" }, () => openShift(db, ctx(), { openingCounted: 0 }));
    expect(tillB.deviceCode).toBe("B");
  });

  it("refuses a negative count and another business's cash account", async () => {
    await expect(openShift(db, ctx(), { openingCounted: -1 })).rejects.toThrow("0 or more");
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(openShift(db, { businessId: other, cashAccountId }, { openingCounted: 0 })).rejects.toThrow("account doesn't exist");
  });

  it("X report: expected cash = float + every cash movement; sales, voids and tenders broken down", async () => {
    const shift = await openShift(db, ctx(), { openingCounted: 1000 });
    await sell([{ accountId: cashAccountId, amount: 500 }]);
    await sell(
      [
        { accountId: cashAccountId, amount: 300 },
        { accountId: bankId, amount: 700 },
      ],
      2,
    );
    const voided = await sell([{ accountId: cashAccountId, amount: 500 }]);
    await voidSale(db, { businessId }, voided.id);
    await createExpense(db, { businessId }, { amount: 100, category: "Tea", accountId: cashAccountId, date: Date.now() });

    const x = await getShiftReport(db, businessId, shift.id);
    expect(x.isOpen).toBe(true);
    expect(x.sales).toEqual({ count: 2, gross: 150000, returns: 0, net: 150000, voided: 1 });
    // 1000 float + 500 + 300 + (500 − 500 voided) − 100 tea
    expect(x.expectedCash).toBe(170000);
    expect(Object.fromEntries(x.receivedByAccount.map((r) => [r.accountName, r.amount]))).toEqual({ "Cash In Hand": 130000, JazzCash: 70000 });
    expect(x.cashMovements.find((m) => m.kind === "expense")?.amount).toBe(-10000);
  });

  it("blind view hides expected cash while open, shows it on the Z", async () => {
    const shift = await openShift(db, ctx(), { openingCounted: 100 });
    await sell([{ accountId: cashAccountId, amount: 500 }]);
    const blind = withoutExpectedCash(await getShiftReport(db, businessId, shift.id));
    expect(blind.expectedCash).toBeNull();
    expect(blind.cashMovements).toEqual([]);
    expect(blind.sales.count).toBe(1);
    const z = await closeShift(db, { businessId }, { shiftId: shift.id, closingCounted: 600 });
    expect(withoutExpectedCash(z).expectedCash).toBe(60000);
  });

  it("ignores what happened before the shift opened", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await sell([{ accountId: cashAccountId, amount: 500 }]);
    vi.setSystemTime(Date.now() + 60_000);
    const shift = await openShift(db, ctx(), { openingCounted: 500 });
    expect(shift.openingExpected).toBe(50000);
    const x = await getShiftReport(db, businessId, shift.id);
    expect(x.sales.count).toBe(0);
    expect(x.expectedCash).toBe(50000);
  });

  it("blind close: a short drawer is posted, the Z keeps the figures, and it can't close twice", async () => {
    const shift = await openShift(db, ctx(), { openingCounted: 1000 });
    await sell([{ accountId: cashAccountId, amount: 500 }]);
    const z = await closeShift(db, { businessId, userName: "Manager" }, { shiftId: shift.id, closingCounted: 1450, note: " short 50 " });
    expect(z.isOpen).toBe(false);
    expect(z.shift.closingExpected).toBe(150000);
    expect(z.shift.difference).toBe(-5000);
    expect(z.shift.note).toBe("short 50");
    expect(z.shift.closedByName).toBe("Manager");
    expect(z.expectedCash).toBe(150000);
    expect(await cash()).toBe(145000);
    expect(await getCurrentShift(db, businessId)).toBeNull();
    await expect(closeShift(db, { businessId }, { shiftId: shift.id, closingCounted: 0 })).rejects.toThrow("already closed");
    expect((await listShifts(db, businessId)).map((s) => s.id)).toEqual([shift.id]);
  });

  it("an exact count posts nothing; an over drawer adds the extra", async () => {
    const a = await openShift(db, ctx(), { openingCounted: 0 });
    await closeShift(db, { businessId }, { shiftId: a.id, closingCounted: 0 });
    expect(await cash()).toBe(0);
    const b = await openShift(db, ctx(), { openingCounted: 0 });
    expect((await closeShift(db, { businessId }, { shiftId: b.id, closingCounted: 20 })).shift.difference).toBe(2000);
    expect(await cash()).toBe(2000);
  });

  it("another business can't see or close the shift", async () => {
    const shift = await openShift(db, ctx(), { openingCounted: 0 });
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(getShiftReport(db, other, shift.id)).rejects.toThrow("not found");
    await expect(closeShift(db, { businessId: other }, { shiftId: shift.id, closingCounted: 0 })).rejects.toThrow("not found");
    expect(await getCurrentShift(db, other)).toBeNull();
  });
});
