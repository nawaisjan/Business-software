import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, branches, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "./create-purchase";
import { createSale } from "./create-sale";
import { voidPurchase, checkPurchaseDelete } from "./void-purchase";
import { listPurchases } from "./list-purchases";
import { getPurchaseDetail } from "./get-purchase-detail";
import { getBillHistory } from "./bill-history";
import { getStockLevel } from "../inventory/get-stock-level";
import { getCostPosition } from "../costing/stock-cost";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyStatement } from "../reports/get-party-statement";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { getOpenBills } from "../ledger/bill-matching";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { searchPurchases } from "../returns/search-purchases";
import { updateStockSettings } from "../settings/update-business-profile";
import { updateBooksSettings } from "../books/month-lock";
import { checkBooks } from "../books/post-history";
import { getPartyTotals, getVoidsAndReturns } from "../books/more-reports";
import { getDayBook } from "../reports/get-day-book";
import { getPurchasedItems } from "../reports/get-party-items";
import { countDeletedByStaff } from "../alerts/alerts";

const DAY = 86_400_000;

describe("deleting a purchase (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let supplierId: string;
  const now = Date.now();
  const range = { dateStart: now - DAY, dateEnd: now + DAY };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Karachi Traders", type: "supplier" }))!.id;
  });

  /** 10 cups @ Rs 100 on the supplier's khata, Rs 400 paid now from cash. */
  const buy = (qty = 10, extra: { remadeFromId?: string } = {}) =>
    createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 400, payingAccountId: cashId },
      { partyId: supplierId, billNumber: "KT-1", date: now, items: [{ itemId: cupId, qty, unitCost: 100 }], ...extra },
    );
  /** Sold on a customer's khata. */
  const sell = async (qty: number) => {
    const customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    return createSale(
      db,
      { businessId, warehouseId },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: cupId, qty, unitPrice: 200 }] },
    );
  };

  it("undoes stock, khata, cash and books, and keeps the bill with who and why", async () => {
    const owner = (await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" }))!.id;
    const p = await buy();
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-60000);

    await voidPurchase(db, { businessId, userId: owner }, p.id, { reason: "duplicate" });

    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(0);
    expect(await getCostPosition(db, businessId, cupId)).toEqual({ qty: 0, value: 0 });
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(0);
    expect(await checkBooks(db, businessId)).toEqual([]);

    // Gone from the list and the supplier's khata; kept in the Deleted view with who and why.
    expect((await listPurchases(db, { businessId, ...range })).rows).toEqual([]);
    const statement = await getPartyStatement(db, { businessId, partyId: supplierId, dateStart: 0, dateEnd: now + DAY });
    expect(statement.rows).toEqual([]);
    const deleted = await listPurchases(db, { businessId, ...range, deleted: true });
    expect(deleted.rows.map((r) => [r.billNumber, r.deleted])).toEqual([
      ["KT-1", { byName: "Owner", reason: "duplicate", note: null, remadeAsId: null }],
    ]);
    expect(deleted.totalAmount).toBe(0);
    const detail = await getPurchaseDetail(db, { businessId, purchaseId: p.id });
    expect(detail!.deleted).toMatchObject({ byName: "Owner", reason: "duplicate" });
    expect((await getBillHistory(db, { businessId, kind: "purchase", id: p.id }))![0]).toMatchObject({
      kind: "voided",
      by: "Owner",
    });

    // Not counted in reports: day book, items bought, purchases per supplier.
    expect(await getDayBook(db, { businessId, ...range })).toEqual([]);
    expect(await getPurchasedItems(db, { businessId, partyId: supplierId, ...range })).toEqual([]);
    const perSupplier = await getPartyTotals(db, businessId, "suppliers", [{ start: now - DAY, end: now + DAY }]);
    expect(perSupplier.flatMap((r) => r.amounts).reduce((x, y) => x + y, 0)).toBe(0);

    // Can't be returned, found for a return, or deleted twice.
    expect(await searchPurchases(db, { businessId, query: "KT" })).toEqual([]);
    await expect(
      createPurchaseReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId },
        {
          purchaseId: p.id,
          date: now,
          refundMethod: "khata",
          lines: [{ purchaseItemId: "x", qty: 1 }],
        },
      ),
    ).rejects.toThrow("This purchase was deleted, so it can't be returned.");
    await expect(voidPurchase(db, { businessId }, p.id, { reason: "mistake" })).rejects.toThrow("already deleted");

    // The owner's report and the staff alert (the owner's own delete isn't an alert).
    expect((await getVoidsAndReturns(db, businessId, { start: now - DAY, end: now + DAY }))[0]).toMatchObject({
      kind: "purchase",
      number: "KT-1",
      partyName: "Karachi Traders",
      amount: 100000,
      byName: "Owner",
      why: { reason: "duplicate", note: null },
    });
    expect(await countDeletedByStaff(db, businessId, null, Date.now() + 1000)).toBe(0);
  });

  it("asks for a reason", async () => {
    const p = await buy();
    await expect(voidPurchase(db, { businessId }, p.id, {} as never)).rejects.toThrow();
    await expect(voidPurchase(db, { businessId }, p.id, { reason: "other" })).rejects.toThrow(/Write why you are deleting it/);
  });

  it("stock already sold: goes below zero with a warning, or is refused when the shop stops stock below zero", async () => {
    const p = await buy();
    await sell(4);
    expect(await checkPurchaseDelete(db, { businessId }, p.id)).toEqual({
      blocked: null,
      belowZero: [{ name: "Cup", after: -4 }],
      paid: [{ account: "Cash", amount: 40000 }],
    });

    await updateStockSettings(db, businessId, { stopSaleBelowZero: true });
    const check = await checkPurchaseDelete(db, { businessId }, p.id);
    expect(check.blocked).toMatch(/Cup: only 6 left, but this purchase added 10/);
    await expect(voidPurchase(db, { businessId }, p.id, { reason: "mistake" })).rejects.toThrow(/only 6 left/);

    await updateStockSettings(db, businessId, { stopSaleBelowZero: false });
    await voidPurchase(db, { businessId }, p.id, { reason: "mistake" });
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(-4);
    expect(await checkBooks(db, businessId)).toEqual([]);
    // The next purchase restarts the average at its own cost.
    await buy(10);
    expect(await getStockLevel(db, { businessId, itemId: cupId, warehouseId })).toBe(6);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("refuses a purchase with a return, in a closed month, or from another branch", async () => {
    const p = await buy();
    const [line] = (await getPurchaseDetail(db, { businessId, purchaseId: p.id }))!.lines;
    expect(line).toBeDefined();
    const returnable = await import("../returns/get-returnable-purchase").then((m) =>
      m.getReturnablePurchase(db, businessId, p.id),
    );
    await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        purchaseId: p.id,
        date: now,
        refundMethod: "khata",
        lines: [{ purchaseItemId: returnable!.lines[0]!.purchaseItemId, qty: 1 }],
      },
    );
    expect((await checkPurchaseDelete(db, { businessId }, p.id)).blocked).toBe(
      "This purchase has a return, so it can't be deleted.",
    );

    const old = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now - 5 * DAY, items: [{ itemId: cupId, qty: 1, unitCost: 100 }] },
    );
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now - 2 * DAY });
    await expect(voidPurchase(db, { businessId }, old.id, { reason: "mistake" })).rejects.toThrow(
      /closed up to .*, so this purchase can't be deleted/,
    );

    const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" }))!.id;
    const karachi = (await insertRow(db, branches, { businessId, name: "Karachi" }))!.id;
    const there = await createPurchase(
      db,
      { businessId, branchId: lahore, warehouseId },
      { partyId: supplierId, date: now, items: [{ itemId: cupId, qty: 1, unitCost: 100 }] },
    );
    await expect(voidPurchase(db, { businessId, branchId: karachi }, there.id, { reason: "mistake" })).rejects.toThrow(
      "This purchase was made at Lahore. Delete it at a Lahore till.",
    );
    await voidPurchase(db, { businessId, branchId: lahore }, there.id, { reason: "mistake" });
  });

  it("a later payment linked to it stays on the khata as money given in advance", async () => {
    const p = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now, items: [{ itemId: cupId, qty: 10, unitCost: 100 }] },
    );
    await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: supplierId,
        accountId: cashId,
        direction: "out",
        amount: 300,
        date: now,
        links: [{ billId: p.id, amount: 300 }],
      },
    );
    await voidPurchase(db, { businessId }, p.id, { reason: "mistake" });
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(30000);
    expect(await getOpenBills(db, businessId, { partyId: supplierId })).toEqual([]);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("Bring back makes a new purchase once, linked to the deleted one", async () => {
    const p = await buy();
    const live = await buy();
    await expect(buy(10, { remadeFromId: live.id })).rejects.toThrow(/wasn't found/);
    await voidPurchase(db, { businessId }, p.id, { reason: "mistake" });
    const again = await buy(10, { remadeFromId: p.id });
    expect((await listPurchases(db, { businessId, ...range, deleted: true })).rows[0]!.deleted!.remadeAsId).toBe(again.id);
    expect((await getPurchaseDetail(db, { businessId, purchaseId: again.id }))!.remadeFromId).toBe(p.id);
    await expect(buy(10, { remadeFromId: p.id })).rejects.toThrow(/already made again/);
  });

  it("refuses another business's purchase", async () => {
    const p = await buy();
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(voidPurchase(db, { businessId: other }, p.id, { reason: "mistake" })).rejects.toThrow("Purchase not found.");
  });
});
