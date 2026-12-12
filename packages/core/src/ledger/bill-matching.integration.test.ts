import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, accounts, parties, saleItems } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { busyDay } from "../test-utils/busy-day";
import { insertRow } from "../lib/db";
import { matchOpenAmounts, matchPartyBills, getOpenBills, billKey } from "./bill-matching";
import { recordPartyPayment, editPartyPayment, deletePartyPayment } from "./record-party-payment";
import { getPartyBalance } from "./get-party-balance";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { getBillHistory } from "../invoice/bill-history";
import { listPurchases } from "../invoice/list-purchases";
import { createSaleReturn } from "../returns/create-sale-return";
import { getSaleReport } from "../reports/get-sale-report";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";

const open = (items: { key: string; at: number; amount: number }[], links: { from: string; to: string; amount: number }[] = []) =>
  Object.fromEntries(matchOpenAmounts(items, links).open);

describe("matchOpenAmounts", () => {
  it("payments clear the oldest amounts first", () => {
    expect(
      open([
        { key: "a", at: 1, amount: 100 },
        { key: "b", at: 2, amount: 200 },
        { key: "p", at: 3, amount: -150 },
      ]),
    ).toEqual({ a: 0, b: 150, p: 0 });
  });
  it("an advance paid before a bill covers that bill; extra stays as credit", () => {
    expect(
      open([
        { key: "p", at: 1, amount: -100 },
        { key: "a", at: 2, amount: 300 },
      ]),
    ).toEqual({ p: 0, a: 200 });
    expect(
      open([
        { key: "a", at: 1, amount: 100 },
        { key: "p", at: 2, amount: -250 },
      ]),
    ).toEqual({ a: 0, p: -150 });
  });
  it("the order of the input doesn't matter", () => {
    expect(
      open([
        { key: "p", at: 3, amount: -150 },
        { key: "b", at: 2, amount: 200 },
        { key: "a", at: 1, amount: 100 },
      ]),
    ).toEqual({ a: 0, b: 150, p: 0 });
  });
  it("links settle their bill first; the rest of the payment settles the oldest", () => {
    const items = [
      { key: "a", at: 1, amount: 100 },
      { key: "b", at: 2, amount: 200 },
      { key: "p", at: 3, amount: -250 },
    ];
    expect(open(items, [{ from: "p", to: "b", amount: 200 }])).toEqual({ a: 50, b: 0, p: 0 });
  });
  it("a link never settles more than the bill owes or the payment holds", () => {
    const items = [
      { key: "a", at: 1, amount: 100 },
      { key: "b", at: 2, amount: 50 },
      { key: "p", at: 3, amount: -80 },
    ];
    // Asks for 500 on b (owes 50); the 30 left of the payment goes to the oldest.
    expect(open(items, [{ from: "p", to: "b", amount: 500 }])).toEqual({ a: 70, b: 0, p: 0 });
    // Two links worth more than the payment: the second gets what's left.
    expect(
      open(items, [
        { from: "p", to: "a", amount: 60 },
        { from: "p", to: "b", amount: 50 },
      ]),
    ).toEqual({ a: 40, b: 30, p: 0 });
  });
  it("a purchase nets against a sale for a party on both sides, like their khata", () => {
    expect(
      open([
        { key: "sale", at: 1, amount: 500 },
        { key: "purchase", at: 2, amount: -300 },
      ]),
    ).toEqual({ sale: 200, purchase: 0 });
  });
});

describe("bill matching (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let itemId: string;
  let customer: string;
  const day = (d: number) => Date.UTC(2026, 10, d);
  const range = { dateStart: day(1), dateEnd: day(30) };

  /** An unpaid customer sale worth `rupees`, on day `d`. */
  const sale = (d: number, rupees: number, number: string, partyId = customer) =>
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: number },
      { partyId, date: day(d), channel: "invoice", items: [{ itemId, qty: 1, unitPrice: rupees }] },
    );
  const pay = (amount: number, links?: { billId: string; amount: number }[], d = 20) =>
    recordPartyPayment(
      db,
      { businessId },
      { partyId: customer, accountId: cashId, direction: "in", amount, date: day(d), links },
    );
  const bills = async () =>
    Object.fromEntries(
      (await getSaleReport(db, { businessId, ...range })).rows.map((r) => [r.invoiceNumber, [r.balance / 100, r.paymentStatus]]),
    );

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    itemId = (await insertRow(db, items, { businessId, name: "Cement", salePrice: 100000 })).id;
    customer = (await insertRow(db, parties, { businessId, name: "Bilal Traders", type: "customer" })).id;
  });

  it("a khata payment settles the oldest bills, so the Sales list stops showing them unpaid", async () => {
    await sale(1, 1000, "INV-1");
    await sale(2, 1000, "INV-2");
    await sale(3, 1000, "INV-3");
    await pay(1500);
    expect(await bills()).toEqual({ "INV-1": [0, "paid"], "INV-2": [500, "partial"], "INV-3": [1000, "unpaid"] });

    const report = await getSaleReport(db, { businessId, ...range });
    expect(report.totalUnpaid).toBe(await getPartyBalance(db, { businessId, partyId: customer }));
    // The Status filter uses the live status.
    const unpaid = await getSaleReport(db, { businessId, ...range, statuses: ["unpaid"] });
    expect(unpaid.rows.map((r) => r.invoiceNumber)).toEqual(["INV-3"]);
  });

  it("a linked payment settles the bills it names; money left over settles the oldest", async () => {
    await sale(1, 1000, "INV-1");
    const second = await sale(2, 1000, "INV-2");
    const third = await sale(3, 1000, "INV-3");
    await pay(2500, [
      { billId: third.id, amount: 1000 },
      { billId: second.id, amount: 1000 },
    ]);
    expect(await bills()).toEqual({ "INV-1": [500, "partial"], "INV-2": [0, "paid"], "INV-3": [0, "paid"] });

    // Ageing agrees: what's open is INV-1's 500, dated with that bill.
    const ageing = await getReceivablesAgeing(db, businessId, { asOf: day(10) });
    expect(ageing.rows[0]).toMatchObject({ balance: 50000, oldestOpenAt: day(1) });
  });

  it("editing a payment replaces its links; deleting it reopens its bills", async () => {
    const first = await sale(1, 1000, "INV-1");
    const second = await sale(2, 1000, "INV-2");
    const entry = await pay(1000, [{ billId: second.id, amount: 1000 }]);
    expect(await bills()).toEqual({ "INV-1": [1000, "unpaid"], "INV-2": [0, "paid"] });

    // The edit window lists both bills as they'd be without this payment, with its link.
    const open = await getOpenBills(db, businessId, { partyId: customer, entryId: entry.id });
    expect(open.map((b) => [b.number, b.owed / 100, b.linked / 100])).toEqual([
      ["INV-1", 1000, 0],
      ["INV-2", 1000, 1000],
    ]);

    const edited = await editPartyPayment(
      db,
      { businessId },
      {
        entryId: entry.id,
        partyId: customer,
        accountId: cashId,
        direction: "in",
        amount: 1000,
        date: day(20),
        links: [{ billId: first.id, amount: 1000 }],
      },
    );
    expect(await bills()).toEqual({ "INV-1": [0, "paid"], "INV-2": [1000, "unpaid"] });

    await deletePartyPayment(db, { businessId }, edited.id, { reason: "mistake" });
    expect(await bills()).toEqual({ "INV-1": [1000, "unpaid"], "INV-2": [1000, "unpaid"] });
  });

  it("voiding a linked bill frees its money for the next oldest; an edited bill keeps its link", async () => {
    await sale(1, 1000, "INV-1");
    await sale(2, 1000, "INV-2");
    const third = await sale(3, 1000, "INV-3");
    await pay(1000, [{ billId: third.id, amount: 1000 }]);

    // Edited (voided and saved again): the link follows the corrected bill.
    const corrected = await replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-3B" }, third.id, {
      partyId: customer,
      date: day(3),
      channel: "invoice",
      items: [{ itemId, qty: 1, unitPrice: 1000 }],
    });
    expect((await bills())["INV-3B"]).toEqual([0, "paid"]);

    // Voided: the money goes back on the khata and settles the oldest bill.
    await voidSale(db, { businessId }, corrected.id);
    // The deleted bill leaves the Sales list.
    expect(await bills()).toEqual({ "INV-1": [0, "paid"], "INV-2": [1000, "unpaid"] });
  });

  it("a return lowers what's owed on its own bill", async () => {
    const first = await sale(1, 1000, "INV-1");
    await sale(2, 1000, "INV-2");
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, first.id));
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: first.id, date: day(5), refundMethod: "khata", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    await pay(500);
    expect(await bills()).toEqual({ "INV-1": [0, "paid"], "INV-2": [500, "partial"] });
  });

  it("refuses links that don't fit: more than owed, more than the payment, someone else's bill", async () => {
    const first = await sale(1, 1000, "INV-1");
    const second = await sale(2, 1000, "INV-2");
    await expect(pay(2000, [{ billId: first.id, amount: 1500 }])).rejects.toThrow("still owed on it");
    await expect(
      pay(1000, [
        { billId: first.id, amount: 800 },
        { billId: second.id, amount: 800 },
      ]),
    ).rejects.toThrow("more than this payment");
    await expect(
      pay(1000, [
        { billId: first.id, amount: 500 },
        { billId: first.id, amount: 500 },
      ]),
    ).rejects.toThrow("listed twice");
    const other = (await insertRow(db, parties, { businessId, name: "Other", type: "customer" })).id;
    const theirs = await sale(1, 1000, "INV-9", other);
    await expect(pay(500, [{ billId: theirs.id, amount: 500 }])).rejects.toThrow("isn't one of this customer's bills");
    // A bill already settled from the khata can't be linked again.
    await pay(1000);
    await expect(pay(500, [{ billId: first.id, amount: 500 }])).rejects.toThrow("still owed on it");
    // Nothing half-saved: only the plain payment is on the khata.
    expect(await getPartyBalance(db, { businessId, partyId: customer })).toBe(100000);
  });

  it("'Collect payment' on a bill takes only what the khata hasn't settled", async () => {
    const first = await sale(1, 1000, "INV-1");
    await pay(600);
    await expect(
      recordSalePayment(db, { businessId }, { saleId: first.id, amount: 500, accountId: cashId, date: day(21) }),
    ).rejects.toThrow("more than the remaining");
    await recordSalePayment(db, { businessId }, { saleId: first.id, amount: 400, accountId: cashId, date: day(21) });
    expect(await bills()).toEqual({ "INV-1": [0, "paid"] });
  });

  it("the bill shows what's still owed and the khata money that settled it", async () => {
    const first = await sale(1, 1000, "INV-1");
    await pay(300, undefined, 10);
    await pay(200, [{ billId: first.id, amount: 200 }], 12);
    expect(await getSaleDetail(db, { businessId, saleId: first.id })).toMatchObject({ owed: 50000, paymentStatus: "partial" });
    const history = await getBillHistory(db, { businessId, kind: "sale", id: first.id });
    expect(history!.filter((e) => e.kind === "khata")).toEqual([
      { kind: "khata", by: null, at: day(12), amount: 20000, linked: true },
      { kind: "khata", by: null, at: day(10), amount: 30000, linked: false },
    ]);
  });

  it("supplier bills work the same way", async () => {
    const supplier = (await insertRow(db, parties, { businessId, name: "Mill", type: "supplier" })).id;
    const buy = (d: number, rupees: number) =>
      createPurchase(
        db,
        { businessId, warehouseId },
        { partyId: supplier, date: day(d), items: [{ itemId, qty: 1, unitCost: rupees }] },
      );
    await buy(1, 1000);
    const second = await buy(2, 1000);
    await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: supplier,
        accountId: cashId,
        direction: "out",
        amount: 1300,
        date: day(20),
        links: [{ billId: second.id, amount: 1000 }],
      },
    );
    const list = await listPurchases(db, { businessId, ...range });
    expect(list.rows.map((r) => [r.date, r.onCredit / 100, r.paid / 100, r.paymentStatus]).sort()).toEqual([
      [day(1), 700, 300, "partial"],
      [day(2), 0, 1000, "paid"],
    ]);
    expect(list.totalOnCredit).toBe(-(await getPartyBalance(db, { businessId, partyId: supplier })));
    // Money paid out links only to purchases, money received only to sales.
    await expect(
      recordPartyPayment(
        db,
        { businessId },
        {
          partyId: supplier,
          accountId: cashId,
          direction: "in",
          amount: 100,
          date: day(20),
          links: [{ billId: second.id, amount: 100 }],
        },
      ),
    ).rejects.toThrow("isn't one of this customer's bills");
  });

  it("on a busy day, every party's open bills and entries add up to their khata balance", async () => {
    const busy = await busyDay();
    const matched = await matchPartyBills(busy.db, busy.businessId);
    expect(matched.size).toBeGreaterThan(0);
    for (const [partyId, m] of matched) {
      const open = [...m.items.values()].reduce((s, i) => s + i.open, 0);
      expect(open).toBe(await getPartyBalance(busy.db, { businessId: busy.businessId, partyId }));
      // Settled down to one side: never both something owed and credit waiting.
      const sides = new Set([...m.items.values()].filter((i) => i.open !== 0).map((i) => Math.sign(i.open)));
      expect(sides.size).toBeLessThanOrEqual(1);
    }
    expect(matched.get(busy.khataSale.partyId!)?.items.has(billKey("sale", busy.khataSale.id))).toBe(true);
  });
});
