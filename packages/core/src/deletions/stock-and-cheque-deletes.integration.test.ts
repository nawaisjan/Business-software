import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, branches, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { undoStockMovement } from "../inventory/undo-stock-movement";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { listStockMoves } from "../inventory/list-stock-moves";
import { checkStockAdjustmentDelete, voidStockAdjustment } from "../inventory/void-stock-adjustment";
import { getStockLevel } from "../inventory/get-stock-level";
import { getCostPosition } from "../costing/stock-cost";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { cancelCheque, clearCheque, listCheques, recordCheque, undoChequeClearing, bounceCheque } from "../ledger/cheques";
import { updateStockSettings } from "../settings/update-business-profile";
import { updateBooksSettings } from "../books/month-lock";
import { checkBooks } from "../books/post-history";
import { getVoidsAndReturns } from "../books/more-reports";
import { countDeletedByStaff } from "../alerts/alerts";

const DAY = 86_400_000;

describe("deleting stock in/out and cheque corrections (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  let cupId: string;
  let ownerId: string;
  const now = Date.now();
  const period = { start: now - 10 * DAY, end: now + DAY };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "HBL", type: "bank" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000, purchasePrice: 10000 }))!.id;
    ownerId = (await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" }))!.id;
  });

  const adjust = (direction: "in" | "out", qty: number, extra: { date?: number; remadeFromId?: string } = {}) =>
    adjustItemStock(
      db,
      { businessId },
      {
        itemId: cupId,
        warehouseId,
        direction,
        qty,
        reason: direction === "in" ? "found" : "damaged",
        date: extra.date ?? now,
        remadeFromId: extra.remadeFromId,
      },
    );
  const stock = () => getStockLevel(db, { businessId, itemId: cupId, warehouseId });
  const moves = async () => (await listStockMoves(db, businessId, { start: 0, end: now + DAY, limit: 50, offset: 0 })).rows;

  describe("stock in/out", () => {
    it("deleting a stock in takes it back out at the same value, keeps both rows, and shows who and why", async () => {
      const found = await adjust("in", 10);
      expect(await stock()).toBe(10);
      expect((await moves()).map((m) => [m.reason, m.deletable])).toEqual([["manual_adjustment", true]]);

      expect(await checkStockAdjustmentDelete(db, { businessId }, found.id)).toEqual({ blocked: null, belowZero: [], money: [] });
      await voidStockAdjustment(db, { businessId, userId: ownerId }, found.id, { reason: "duplicate" });
      expect(await stock()).toBe(0);
      expect(await getCostPosition(db, businessId, cupId)).toEqual({ qty: 0, value: 0 });
      expect(await checkBooks(db, businessId)).toEqual([]);
      // Both rows stay in the stock book; neither can be deleted now.
      expect((await moves()).map((m) => [m.reason, m.changeQty, m.deletable])).toEqual([
        ["adjustment_void", -10, false],
        ["manual_adjustment", 10, false],
      ]);
      expect(
        (await getVoidsAndReturns(db, businessId, period)).map((r) => [r.kind, r.detail, r.byName, r.why, r.amount]),
      ).toEqual([["stockAdjustment", "Cup +10", "Owner", { reason: "duplicate", note: null }, 100000]]);
      await expect(voidStockAdjustment(db, { businessId }, found.id, { reason: "mistake" })).rejects.toThrow("already undone");
    });

    it("a stock out comes back; one undone from the toast can't be deleted again; sales can't be deleted here", async () => {
      await adjust("in", 10);
      const damaged = await adjust("out", 3);
      await voidStockAdjustment(db, { businessId }, damaged.id, { reason: "mistake" });
      expect(await stock()).toBe(10);
      expect(await checkBooks(db, businessId)).toEqual([]);

      const quick = await adjust("out", 1);
      await undoStockMovement(db, { businessId }, [quick.id]);
      expect((await checkStockAdjustmentDelete(db, { businessId }, quick.id)).blocked).toBe(
        "This stock change is already undone.",
      );

      const sale = await createSale(
        db,
        { businessId, warehouseId, amountReceived: 200, receivingAccountId: cashId },
        { partyId: null, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 1, unitPrice: 200 }] },
      );
      const saleRow = (await moves()).find((m) => m.refId === sale.id)!;
      expect(saleRow.deletable).toBe(false);
      await expect(voidStockAdjustment(db, { businessId }, saleRow.id, { reason: "mistake" })).rejects.toThrow(
        /Only stock in\/out can be deleted here/,
      );
    });

    it("stock already sold follows the shop's below-zero setting", async () => {
      const found = await adjust("in", 10);
      await createSale(
        db,
        { businessId, warehouseId, amountReceived: 1200, receivingAccountId: cashId },
        { partyId: null, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 6, unitPrice: 200 }] },
      );
      expect((await checkStockAdjustmentDelete(db, { businessId }, found.id)).belowZero).toEqual([{ name: "Cup", after: -6 }]);
      await updateStockSettings(db, businessId, { stopSaleBelowZero: true });
      expect((await checkStockAdjustmentDelete(db, { businessId }, found.id)).blocked).toMatch(
        /Cup: only 4 left, but this added 10/,
      );
      await expect(voidStockAdjustment(db, { businessId }, found.id, { reason: "mistake" })).rejects.toThrow(/only 4 left/);
      await updateStockSettings(db, businessId, { stopSaleBelowZero: false });
      await voidStockAdjustment(db, { businessId }, found.id, { reason: "mistake" });
      expect(await stock()).toBe(-6);
      expect(await checkBooks(db, businessId)).toEqual([]);
    });

    it("a bulk stock edit can be deleted too; closed months and other branches are refused", async () => {
      await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: cupId, stockAdjustment: 4 }]);
      const bulk = (await moves())[0]!;
      expect(bulk).toMatchObject({ refType: "bulk_update", deletable: true });
      await voidStockAdjustment(db, { businessId }, bulk.id, { reason: "mistake" });
      expect(await stock()).toBe(0);

      const old = await adjust("in", 2, { date: now - 5 * DAY });
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now - 2 * DAY });
      expect((await checkStockAdjustmentDelete(db, { businessId }, old.id)).blocked).toMatch(
        /so this stock change can't be deleted/,
      );

      const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" }))!.id;
      const karachi = (await insertRow(db, branches, { businessId, name: "Karachi" }))!.id;
      const there = (await insertRow(db, warehouses, { businessId, name: "Lahore shop", branchId: lahore }))!.id;
      const moved = await adjustItemStock(
        db,
        { businessId },
        { itemId: cupId, warehouseId: there, direction: "in", qty: 1, reason: "found", date: now },
      );
      await expect(voidStockAdjustment(db, { businessId, branchId: karachi }, moved.id, { reason: "mistake" })).rejects.toThrow(
        "This stock change was made at Lahore. Delete it at a Lahore till.",
      );
    });

    it("Bring back makes it again once, linked; a staff delete alerts the owner", async () => {
      const cashier = (await insertRow(db, users, { businessId, name: "Sara", role: "cashier", pinHash: "x" }))!.id;
      const found = await adjust("in", 5);
      await voidStockAdjustment(db, { businessId, userId: cashier }, found.id, { reason: "mistake" });
      expect(await countDeletedByStaff(db, businessId, null, Date.now() + 1000)).toBe(1);
      await adjust("in", 5, { remadeFromId: found.id });
      expect((await getVoidsAndReturns(db, businessId, period))[0]).toMatchObject({ kind: "stockAdjustment", remade: true });
      await expect(adjust("in", 5, { remadeFromId: found.id })).rejects.toThrow(/already made again/);
      expect(await stock()).toBe(5);
    });
  });

  describe("cheques", () => {
    let aliId: string;
    beforeEach(async () => {
      aliId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    });
    const receive = (chequeDate = now - DAY) =>
      recordCheque(
        db,
        { businessId },
        { partyId: aliId, direction: "in", number: "001234", bank: "HBL", amount: 5000, chequeDate },
      );

    it("cancelling a pending cheque asks why and keeps who", async () => {
      const cheque = await receive();
      await expect(cancelCheque(db, { businessId }, cheque.id, { reason: "other" })).rejects.toThrow(/Write why/);
      await cancelCheque(db, { businessId, userId: ownerId }, cheque.id, { reason: "mistake" });
      expect(
        (await getVoidsAndReturns(db, businessId, period)).map((r) => [r.kind, r.number, r.partyName, r.amount, r.byName]),
      ).toEqual([["chequeCancelled", "001234", "Ali", 500000, "Owner"]]);
    });

    it("undoing a clearing puts the khata and bank back and the cheque waits again; it can clear and be undone again", async () => {
      const cheque = await receive();
      await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: bankId, date: now });
      expect(await getPartyBalance(db, { businessId, partyId: aliId })).toBe(-500000);
      expect((await listCheques(db, businessId))[0]).toMatchObject({ status: "cleared", accountName: "HBL" });

      const back = await undoChequeClearing(db, { businessId, userId: ownerId }, cheque.id, { reason: "mistake" });
      expect(back).toMatchObject({ status: "pending", accountId: null, clearedAt: null, bouncedAt: null });
      expect(await getPartyBalance(db, { businessId, partyId: aliId })).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
      expect(await checkBooks(db, businessId)).toEqual([]);
      await expect(undoChequeClearing(db, { businessId }, cheque.id, { reason: "mistake" })).rejects.toThrow(
        /Only a cleared cheque/,
      );

      // Cleared again, then undone again: one report row per clearing.
      await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: cashId, date: now });
      await undoChequeClearing(db, { businessId }, cheque.id, { reason: "duplicate" });
      expect((await getVoidsAndReturns(db, businessId, period)).map((r) => r.kind)).toEqual(["chequeUnclear", "chequeUnclear"]);
      expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(0);
      // A real bounce still works afterwards.
      await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: bankId, date: now });
      await bounceCheque(db, { businessId }, { chequeId: cheque.id, date: now });
      expect(await getPartyBalance(db, { businessId, partyId: aliId })).toBe(0);
      expect(await checkBooks(db, businessId)).toEqual([]);
    });

    it("a clearing in a closed month can't be undone", async () => {
      const cheque = await receive(now - 6 * DAY);
      await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: bankId, date: now - 5 * DAY });
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now - 2 * DAY });
      await expect(undoChequeClearing(db, { businessId }, cheque.id, { reason: "mistake" })).rejects.toThrow(
        /so this cheque's clearing can't be deleted/,
      );
      await expect(cancelCheque(db, { businessId }, cheque.id, { reason: "mistake" })).rejects.toThrow(/Undo its clearing first/);
    });
  });
});
