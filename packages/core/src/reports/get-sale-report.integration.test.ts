import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { voidSale } from "../invoice/void-sale";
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

    await recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: dayStart + 2000 });

    const result = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows[0]!.balance).toBe(0);
    expect(result.totalPaid).toBe(100000);
    expect(result.totalUnpaid).toBe(0);
  });

  it("filters by channel", async () => {
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" });

    const posOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, channels: ["pos"] });
    expect(posOnly.rows).toHaveLength(1);
    expect(posOnly.rows[0]!.channel).toBe("pos");
  });

  it("filters by status", async () => {
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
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
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 10, unitPrice: 500 }], channel: "invoice" });

    const highOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, amountMin: 1000 });
    expect(highOnly.rows).toHaveLength(1);
    expect(highOnly.rows[0]!.invoiceNumber).toBe("INV-2");
  });

  it("searches by contact name or bill number", async () => {
    const other = await insertRow(db, parties, { businessId, name: "Zainab", type: "customer" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId: other!.id, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });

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
      createSale(db, { businessId, warehouseId, invoiceNumber, createdBy, amountReceived: 500, receivingAccountId: cashAccountId }, { partyId: null, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" });
    await sale("A-1", sara!.id);
    await sale("A-2", owner!.id);
    await sale("A-3", sara!.id);

    const own = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, createdBy: sara!.id, sortBy: "oldest" });
    expect(own.rows.map((r) => r.invoiceNumber)).toEqual(["A-1", "A-3"]);
    expect(own.totalAmount).toBe(100000);
    expect((await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd })).rows).toHaveLength(3);
  });

  it("sorts by amount ascending/descending", async () => {
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "invoice" });

    const desc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountDesc" });
    expect(desc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-2", "INV-1"]);

    const asc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountAsc" });
    expect(asc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-1", "INV-2"]);
  });

  it("excludes a voided sale from totals but still lists it with a zeroed balance", async () => {
    const kept = await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    const voided = await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    await voidSale(db, { businessId }, voided.id);

    const result = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows).toHaveLength(2);
    expect(result.totalAmount).toBe(50000);
    expect(result.totalUnpaid).toBe(50000);

    const voidedRow = result.rows.find((r) => r.id === voided.id)!;
    expect(voidedRow.voidedAt).not.toBeNull();
    expect(voidedRow.balance).toBe(0);
    const keptRow = result.rows.find((r) => r.id === kept.id)!;
    expect(keptRow.voidedAt).toBeNull();
  });

  it("scopes to the given business", async () => {
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });
    await createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });

    const result = await getSaleReport(db, { businessId: otherBusiness!.id, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows).toHaveLength(0);
  });
});
