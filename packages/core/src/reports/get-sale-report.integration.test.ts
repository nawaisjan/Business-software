import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { getSaleReport } from "./get-sale-report";
import { insertRow } from "../lib/db";

describe("getSaleReport (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;
  const dayStart = new Date(2026, 0, 1).getTime();
  const dayEnd = new Date(2026, 0, 2).getTime();

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cashAccount = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cashAccount!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  it("computes balance from account_ledger, not from the party ledger", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    const result = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.total).toBe(100000);
    expect(result.rows[0]!.balance).toBe(60000);
    expect(result.totalPaid).toBe(40000);
    expect(result.totalUnpaid).toBe(60000);
  });

  it("reflects a later recordSalePayment in balance and totals", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    await recordSalePayment(
      db,
      { businessId },
      { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: dayStart + 2000 },
    );

    const result = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows[0]!.balance).toBe(0);
    expect(result.totalPaid).toBe(100000);
    expect(result.totalUnpaid).toBe(0);
  });

  it("filters by channel", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" },
    );

    const posOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, channels: ["pos"] });
    expect(posOnly.rows).toHaveLength(1);
    expect(posOnly.rows[0]!.channel).toBe("pos");
  });

  it("filters by status", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2", amountReceived: 500, receivingAccountId: cashAccountId },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );

    const paidOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, statuses: ["paid"] });
    expect(paidOnly.rows).toHaveLength(1);
    expect(paidOnly.rows[0]!.invoiceNumber).toBe("INV-2");
  });

  it("filters by amount range", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 10, unitPrice: 500 }], channel: "invoice" },
    );

    const highOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, amountMin: 1000 });
    expect(highOnly.rows).toHaveLength(1);
    expect(highOnly.rows[0]!.invoiceNumber).toBe("INV-2");
  });

  it("searches by contact name or bill number", async () => {
    const other = await insertRow(db, parties, { businessId, name: "Zainab", type: "customer" });
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId: other!.id, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );

    const found = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, search: "zain" });
    expect(found.rows).toHaveLength(1);
    expect(found.rows[0]!.partyName).toBe("Zainab");
    const byNumber = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, search: "v-2" });
    expect(byNumber.rows.map((r) => r.invoiceNumber)).toEqual(["INV-2"]);
    // "%" is a literal character, not a wildcard.
    expect((await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, search: "%" })).rows).toHaveLength(0);
  });

  it("lists only one cashier's sales when asked (their own list)", async () => {
    const sara = await insertRow(db, users, { businessId, name: "Sara", role: "cashier", pinHash: "x" });
    const owner = await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" });
    const sale = (invoiceNumber: string, createdBy: string) =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber, createdBy, amountReceived: 500, receivingAccountId: cashAccountId },
        { partyId: null, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" },
      );
    await sale("A-1", sara!.id);
    await sale("A-2", owner!.id);
    await sale("A-3", sara!.id);

    const own = await getSaleReport(db, {
      businessId,
      dateStart: dayStart,
      dateEnd: dayEnd,
      createdBy: sara!.id,
      sortBy: "oldest",
    });
    expect(own.rows.map((r) => r.invoiceNumber)).toEqual(["A-1", "A-3"]);
    expect(own.totalAmount).toBe(100000);
    expect((await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd })).rows).toHaveLength(3);
  });

  it("sorts by amount ascending/descending", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "invoice" },
    );

    const desc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountDesc" });
    expect(desc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-2", "INV-1"]);

    const asc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountAsc" });
    expect(asc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-1", "INV-2"]);
  });

  it("hides deleted bills; the Deleted view lists only bills a person deleted, with who, why and what it became", async () => {
    const admin = (await insertRow(db, users, { businessId, name: "Admin", role: "admin", pinHash: "x" }))!.id;
    const bill = (invoiceNumber: string, extra: Record<string, unknown> = {}) =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber },
        { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice", ...extra },
      );
    const kept = await bill("INV-1");
    const deleted = await bill("INV-2");
    const edited = await bill("INV-3");
    await voidSale(db, { businessId, userId: admin }, deleted.id, { reason: "other", note: "Wrong shop" });
    await replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-3B" }, edited.id, {
      partyId,
      date: dayStart + 1000,
      items: [{ itemId, qty: 2, unitPrice: 500 }],
      channel: "invoice",
    });
    const remade = await bill("INV-4", { remadeFromSaleId: deleted.id });

    const live = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(live.rows.map((r) => r.invoiceNumber).sort()).toEqual(["INV-1", "INV-3B", "INV-4"]);
    expect(live.rows.every((r) => r.deleted === undefined)).toBe(true);
    expect(live.totalAmount).toBe(200000);
    expect(live.rows.find((r) => r.id === kept.id)!.voidedAt).toBeNull();

    const gone = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, deleted: true });
    expect(gone.rows.map((r) => [r.invoiceNumber, r.balance, r.deleted])).toEqual([
      ["INV-2", 0, { byName: "Admin", reason: "other", note: "Wrong shop", remadeAs: remade.invoiceNumber }],
    ]);
    // Totals count only live bills.
    expect(gone.totalAmount).toBe(0);
  });

  it("a reason is required to delete, and 'Other' needs a note", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await expect(voidSale(db, { businessId }, sale.id, {} as never)).rejects.toThrow("Pick why you are deleting it");
    await expect(voidSale(db, { businessId }, sale.id, { reason: "other" })).rejects.toThrow("Write why you are deleting it");
    await expect(
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-9" },
        { partyId, date: dayStart, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice", remadeFromSaleId: sale.id },
      ),
    ).rejects.toThrow("That deleted bill wasn't found.");
  });

  it("scopes to the given business", async () => {
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );

    const result = await getSaleReport(db, { businessId: otherBusiness!.id, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows).toHaveLength(0);
  });
});
