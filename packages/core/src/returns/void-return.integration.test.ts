import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, branches, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { voidPurchase } from "../invoice/void-purchase";
import { getBillHistory } from "../invoice/bill-history";
import { getSaleReport } from "../reports/get-sale-report";
import { getStockLevel } from "../inventory/get-stock-level";
import { getCostPosition } from "../costing/stock-cost";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyStatement } from "../reports/get-party-statement";
import { updateStockSettings } from "../settings/update-business-profile";
import { updateBooksSettings } from "../books/month-lock";
import { checkBooks } from "../books/post-history";
import { getPartyTotals, getVoidsAndReturns } from "../books/more-reports";
import { getDayBook } from "../reports/get-day-book";
import { countDeletedByStaff } from "../alerts/alerts";
import { createSaleReturn } from "./create-sale-return";
import { createPurchaseReturn } from "./create-purchase-return";
import { getReturnableSale } from "./get-returnable-sale";
import { getReturnablePurchase } from "./get-returnable-purchase";
import { listOpenExchangeCredits } from "./list-open-exchange-credits";
import { checkReturnDelete, voidReturn } from "./void-return";

const DAY = 86_400_000;

describe("deleting a return (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let customerId: string;
  let supplierId: string;
  const now = Date.now();
  const period = { start: now - DAY, end: now + DAY };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Karachi Traders", type: "supplier" }))!.id;
  });

  const returnCtx = (extra: { branchId?: string; createdBy?: string } = {}) => ({
    businessId,
    warehouseId,
    cashAccountId: cashId,
    allowWithoutReceipt: false,
    ...extra,
  });
  /** 10 cups @ Rs 100 from the supplier, on the khata. */
  const buy = () =>
    createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, billNumber: "KT-1", date: now, items: [{ itemId: cupId, qty: 10, unitCost: 100 }] },
    );
  /** 3 cups @ Rs 200: paid in cash (walk-in) or on Ali's khata. */
  const sell = (paid: boolean) =>
    createSale(
      db,
      paid ? { businessId, warehouseId, amountReceived: 600, receivingAccountId: cashId } : { businessId, warehouseId },
      { partyId: paid ? null : customerId, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 3, unitPrice: 200 }] },
    );
  const returnSale = async (
    saleId: string,
    refundMethod: "cash" | "khata" | "exchange",
    extra: { remadeFromId?: string; restock?: boolean; qty?: number; date?: number; ctx?: { branchId?: string } } = {},
  ) => {
    const line = (await getReturnableSale(db, businessId, saleId))!.lines[0]!;
    return createSaleReturn(db, returnCtx(extra.ctx), {
      saleId,
      date: extra.date ?? now,
      refundMethod,
      remadeFromId: extra.remadeFromId,
      lines: [{ saleItemId: line.saleItemId, qty: extra.qty ?? 2, restock: extra.restock ?? true }],
    });
  };
  const stock = () => getStockLevel(db, { businessId, itemId: cupId, warehouseId });

  it("a cash sale return: stock, cash and books go back, the bill can be returned again, and the report shows it deleted", async () => {
    const owner = (await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" }))!.id;
    await buy();
    const sale = await sell(true);
    const cost = await getCostPosition(db, businessId, cupId);
    const ret = await returnSale(sale.id, "cash");
    expect(await stock()).toBe(9);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(20000);

    expect(await checkReturnDelete(db, { businessId }, "sale", ret.id)).toEqual({
      blocked: null,
      belowZero: [],
      money: [{ account: "Cash", amount: 40000 }],
    });
    await voidReturn(db, { businessId, userId: owner }, "sale", ret.id, { reason: "mistake" });

    expect(await stock()).toBe(7);
    expect(await getCostPosition(db, businessId, cupId)).toEqual(cost);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(60000);
    expect(await checkBooks(db, businessId)).toEqual([]);
    // All 3 cups can come back again; the bill shows nothing returned.
    expect((await getReturnableSale(db, businessId, sale.id))!.lines[0]!.remainingQty).toBe(3);
    const report = await getSaleReport(db, { businessId, dateStart: now - DAY, dateEnd: now + DAY });
    expect(report.rows.map((r) => r.returned)).toEqual([0]);
    expect(await getBillHistory(db, { businessId, kind: "sale", id: sale.id })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "returnDeleted", number: ret.returnNumber, by: "Owner" }),
        expect.objectContaining({ kind: "return", number: ret.returnNumber }),
      ]),
    );
    // "Deleted and returned": no live return row; one deleted row with who and why.
    expect((await getVoidsAndReturns(db, businessId, period)).map((r) => [r.kind, r.number, r.byName, r.why, r.billId])).toEqual([
      ["saleReturnDeleted", ret.returnNumber, "Owner", { reason: "mistake", note: null }, sale.id],
    ]);
    expect((await getDayBook(db, { businessId, dateStart: now - DAY, dateEnd: now + DAY })).map((r) => r.type)).not.toContain(
      "sale_return",
    );
    // The bill can be deleted now that its return is gone.
    await voidSale(db, { businessId }, sale.id);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("a khata sale return: the khata goes back and the pair is hidden from the statement", async () => {
    await buy();
    const sale = await sell(false);
    const ret = await returnSale(sale.id, "khata");
    expect(await getPartyBalance(db, { businessId, partyId: customerId })).toBe(20000);
    await voidReturn(db, { businessId }, "sale", ret.id, { reason: "mistake" });
    expect(await getPartyBalance(db, { businessId, partyId: customerId })).toBe(60000);
    const statement = await getPartyStatement(db, { businessId, partyId: customerId, dateStart: 0, dateEnd: now + DAY });
    expect(statement.rows.map((r) => r.refType)).toEqual(["sale"]);
    expect(await getPartyTotals(db, businessId, "customers", [period])).toEqual([
      { partyId: customerId, name: "Ali", amounts: [60000] },
    ]);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("an exchange credit can be deleted until a bill uses it", async () => {
    await buy();
    const sale = await sell(true);
    const unused = await returnSale(sale.id, "exchange");
    expect(await listOpenExchangeCredits(db, businessId)).toHaveLength(1);
    expect((await checkReturnDelete(db, { businessId }, "sale", unused.id)).money).toEqual([]);
    await voidReturn(db, { businessId }, "sale", unused.id, { reason: "mistake" });
    expect(await listOpenExchangeCredits(db, businessId)).toEqual([]);
    expect(await checkBooks(db, businessId)).toEqual([]);

    const used = await returnSale(sale.id, "exchange");
    const next = await createSale(
      db,
      { businessId, warehouseId },
      { partyId: null, date: now, channel: "pos", exchangeReturnId: used.id, items: [{ itemId: cupId, qty: 2, unitPrice: 200 }] },
    );
    expect((await checkReturnDelete(db, { businessId }, "sale", used.id)).blocked).toBe(
      `Its credit was used on bill ${next.invoiceNumber}, so it can't be deleted. Delete that bill first.`,
    );
    await expect(voidReturn(db, { businessId }, "sale", used.id, { reason: "mistake" })).rejects.toThrow(/credit was used/);
    // Deleting the new bill frees the credit, and then the return can go.
    await voidSale(db, { businessId }, next.id);
    await voidReturn(db, { businessId }, "sale", used.id, { reason: "mistake" });
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("a return to the supplier: goods come back, the khata goes back, and the purchase can be deleted", async () => {
    const p = await buy();
    const line = (await getReturnablePurchase(db, businessId, p.id))!.lines[0]!;
    const ret = await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { purchaseId: p.id, date: now, refundMethod: "khata", lines: [{ purchaseItemId: line.purchaseItemId, qty: 4 }] },
    );
    expect(await stock()).toBe(6);
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-60000);

    // Nothing comes back into stock negative, so no warnings; no money moved.
    expect(await checkReturnDelete(db, { businessId }, "purchase", ret.id)).toEqual({ blocked: null, belowZero: [], money: [] });
    await voidReturn(db, { businessId }, "purchase", ret.id, { reason: "mistake" });
    expect(await stock()).toBe(10);
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-100000);
    expect((await getReturnablePurchase(db, businessId, p.id))!.lines[0]!.remainingQty).toBe(10);
    expect(await checkBooks(db, businessId)).toEqual([]);
    expect((await getVoidsAndReturns(db, businessId, period)).map((r) => r.kind)).toEqual(["purchaseReturnDeleted"]);
    await expect(voidReturn(db, { businessId }, "purchase", ret.id, { reason: "mistake" })).rejects.toThrow(
      "This return is already deleted.",
    );
    await voidPurchase(db, { businessId }, p.id, { reason: "mistake" });
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("restocked goods already sold again follow the shop's below-zero setting", async () => {
    await buy();
    const sale = await sell(true); // 7 left
    const ret = await returnSale(sale.id, "cash"); // 9
    await createSale(
      db,
      { businessId, warehouseId, amountReceived: 1800, receivingAccountId: cashId },
      { partyId: null, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 9, unitPrice: 200 }] },
    ); // 0 left
    expect((await checkReturnDelete(db, { businessId }, "sale", ret.id)).belowZero).toEqual([{ name: "Cup", after: -2 }]);
    await updateStockSettings(db, businessId, { stopSaleBelowZero: true });
    expect((await checkReturnDelete(db, { businessId }, "sale", ret.id)).blocked).toMatch(/Cup: only 0 left, but this added 2/);
    await updateStockSettings(db, businessId, { stopSaleBelowZero: false });
    await voidReturn(db, { businessId }, "sale", ret.id, { reason: "mistake" });
    expect(await stock()).toBe(-2);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("damaged goods (not restocked) move no stock when the return is deleted", async () => {
    await buy();
    const sale = await sell(true);
    const ret = await returnSale(sale.id, "cash", { restock: false });
    expect(await stock()).toBe(7);
    await voidReturn(db, { businessId }, "sale", ret.id, { reason: "mistake" });
    expect(await stock()).toBe(7);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("refuses in a closed month or at another branch; an unknown return isn't found", async () => {
    await buy();
    const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" }))!.id;
    const karachi = (await insertRow(db, branches, { businessId, name: "Karachi" }))!.id;
    const sale = await sell(true);
    const ret = await returnSale(sale.id, "cash", { ctx: { branchId: lahore } });
    await expect(voidReturn(db, { businessId, branchId: karachi }, "sale", ret.id, { reason: "mistake" })).rejects.toThrow(
      "This return was made at Lahore. Delete it at a Lahore till.",
    );
    const old = await returnSale(sale.id, "cash", { qty: 1, date: now - 5 * DAY });
    await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now - 2 * DAY });
    await expect(voidReturn(db, { businessId }, "sale", old.id, { reason: "mistake" })).rejects.toThrow(
      /so this return can't be deleted/,
    );
    await expect(voidReturn(db, { businessId }, "purchase", ret.id, { reason: "mistake" })).rejects.toThrow("Return not found.");
    await expect(voidReturn(db, { businessId }, "sale", ret.id, { reason: "other" })).rejects.toThrow(/Write why/);
  });

  it("Bring back makes a new return once, linked to the deleted one; staff deletes alert the owner", async () => {
    const cashier = (await insertRow(db, users, { businessId, name: "Sara", role: "cashier", pinHash: "x" }))!.id;
    await buy();
    const sale = await sell(true);
    const ret = await returnSale(sale.id, "cash");
    await voidReturn(db, { businessId, userId: cashier }, "sale", ret.id, { reason: "mistake" });
    expect(await countDeletedByStaff(db, businessId, null, Date.now() + 1000)).toBe(1);

    const again = await returnSale(sale.id, "cash", { remadeFromId: ret.id });
    const rows = await getVoidsAndReturns(db, businessId, period);
    expect(rows.map((r) => [r.kind, r.number, r.remade])).toEqual(
      expect.arrayContaining([
        ["saleReturnDeleted", ret.returnNumber, true],
        ["saleReturn", again.returnNumber, false],
      ]),
    );
    // Only once: a second remake is refused and saves nothing.
    await expect(returnSale(sale.id, "cash", { qty: 1, remadeFromId: ret.id })).rejects.toThrow(/already made again/);
    expect((await getReturnableSale(db, businessId, sale.id))!.lines[0]!.remainingQty).toBe(1);
  });
});
