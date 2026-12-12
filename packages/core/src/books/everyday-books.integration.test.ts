import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { booked } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { createExpense, voidExpense } from "../expenses/expenses";
import { transferMoney } from "../accounts/transfer-money";
import { openShift, closeShift } from "../shifts/shifts";
import { createItem } from "../inventory/create-item";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { undoStockMovement } from "../inventory/undo-stock-movement";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { createTransfer } from "../inventory/stock-transfers";
import { getTrialBalance } from "./trial-balance";

describe("expenses, cash and stock changes in the books (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  const date = Date.UTC(2026, 10, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    bankId = (await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" })).id;
  });

  it("an expense goes to its category's own account; voiding it mirrors the entry", async () => {
    const rent = await createExpense(db, { businessId }, { category: "Rent", amount: 5000, accountId: cashId, date });
    expect(await booked(db, "expense", rent.id)).toEqual({ byAccount: { "Cash In Hand": -500000, Rent: 500000 }, dates: [date] });
    await voidExpense(db, { businessId }, rent.id, { reason: "mistake" });
    expect((await booked(db, "reversal", rent.id)).byAccount).toEqual({ "Cash In Hand": 500000, Rent: -500000 });
  });

  it("money moved between accounts", async () => {
    const moved = await transferMoney(db, { businessId }, { fromAccountId: cashId, toAccountId: bankId, amount: 300, date });
    expect((await booked(db, "transfer", moved.transferId)).byAccount).toEqual({ "Cash In Hand": -30000, "Meezan Bank": 30000 });
  });

  it("a shift's counted cash difference is cash over or short", async () => {
    const ctx = { businessId, cashAccountId: cashId };
    const shift = await openShift(db, ctx, { openingCounted: 50 }); // Rs 50 found, nothing expected
    expect((await booked(db, "shift_open", shift.id)).byAccount).toEqual({ "Cash In Hand": 5000, "Cash over or short": -5000 });
    await closeShift(db, ctx, { shiftId: shift.id, closingCounted: 30 }); // Rs 20 short
    expect((await booked(db, "shift_close", shift.id)).byAccount).toEqual({ "Cash In Hand": -2000, "Cash over or short": 2000 });
  });

  it("stock in/out by reason: losses, the owner's and the shop's own use, stock found; undo mirrors it", async () => {
    const soap = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 10 },
    );
    const adjust = async (direction: "in" | "out", reason: "damaged" | "owner_use" | "shop_use" | "found") => {
      const row = await adjustItemStock(db, { businessId }, { itemId: soap.id, warehouseId, direction, qty: 1, reason, date });
      return { row, books: (await booked(db, "adjustment", row.id)).byAccount };
    };
    const damaged = await adjust("out", "damaged");
    expect(damaged.books).toEqual({ Stock: -10000, "Stock lost or damaged": 10000 });
    expect((await adjust("out", "owner_use")).books).toEqual({ Stock: -10000, "Owner's money out": 10000 });
    expect((await adjust("out", "shop_use")).books).toEqual({ Stock: -10000, "Used in the shop": 10000 });
    expect((await adjust("in", "found")).books).toEqual({ Stock: 10000, "Stock found": -10000 });

    await undoStockMovement(db, { businessId }, [damaged.row.id]);
    expect((await booked(db, "reversal", damaged.row.id)).byAccount).toEqual({ Stock: 10000, "Stock lost or damaged": -10000 });
  });

  it("a bulk count correction is a stock loss; a move between warehouses changes nothing in the books", async () => {
    const soap = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 10 },
    );
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: soap.id, stockAdjustment: -2 }]);
    const store = (await insertRow(db, warehouses, { businessId, name: "Store" })).id;
    await createTransfer(
      db,
      { businessId },
      { fromWarehouseId: warehouseId, toWarehouseId: store, date, lines: [{ itemId: soap.id, qty: 3 }] },
    );

    // Opening Rs 1,000, counted 2 short: stock Rs 800; the move added nothing.
    const balances = Object.fromEntries((await getTrialBalance(db, businessId)).map((r) => [r.name, r.balance]));
    expect(balances).toEqual({ Stock: 80000, "Stock lost or damaged": 20000, "Owner's starting money": -100000 });
  });
});
