import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { voidSale } from "../invoice/void-sale";
import { getSaleReport } from "./get-sale-report";

describe("getSaleReport (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;
  const dayStart = new Date(2026, 0, 1).getTime();
  const dayEnd = new Date(2026, 0, 2).getTime();

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
    const [cashAccount] = await db.insert(accounts).values({ businessId, name: "Cash In Hand", type: "cash" }).returning();
    cashAccountId = cashAccount!.id;
    const [item] = await db.insert(items).values({ businessId, name: "Cup", salePrice: 50000 }).returning();
    itemId = item!.id;
    const [party] = await db.insert(parties).values({ businessId, name: "Ali", type: "customer" }).returning();
    partyId = party!.id;
  });

  it("computes balance from account_ledger, not from the party ledger", async () => {
    createSale(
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
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: dayStart + 2000 });

    const result = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows[0]!.balance).toBe(0);
    expect(result.totalPaid).toBe(100000);
    expect(result.totalUnpaid).toBe(0);
  });

  it("filters by channel", async () => {
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos" });

    const posOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, channels: ["pos"] });
    expect(posOnly.rows).toHaveLength(1);
    expect(posOnly.rows[0]!.channel).toBe("pos");
  });

  it("filters by status", async () => {
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2", amountReceived: 500, receivingAccountId: cashAccountId },
      { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );

    const paidOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, statuses: ["paid"] });
    expect(paidOnly.rows).toHaveLength(1);
    expect(paidOnly.rows[0]!.invoiceNumber).toBe("INV-2");
  });

  it("filters by amount range", async () => {
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 10, unitPrice: 500 }], channel: "invoice" });

    const highOnly = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, amountMin: 1000 });
    expect(highOnly.rows).toHaveLength(1);
    expect(highOnly.rows[0]!.invoiceNumber).toBe("INV-2");
  });

  it("searches by contact name", async () => {
    const [other] = await db.insert(parties).values({ businessId, name: "Zainab", type: "customer" }).returning();
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId: other!.id, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });

    const found = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, searchContact: "zain" });
    expect(found.rows).toHaveLength(1);
    expect(found.rows[0]!.partyName).toBe("Zainab");
  });

  it("sorts by amount ascending/descending", async () => {
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "invoice" });

    const desc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountDesc" });
    expect(desc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-2", "INV-1"]);

    const asc = await getSaleReport(db, { businessId, dateStart: dayStart, dateEnd: dayEnd, sortBy: "amountAsc" });
    expect(asc.rows.map((r) => r.invoiceNumber)).toEqual(["INV-1", "INV-2"]);
  });

  it("excludes a voided sale from totals but still lists it with a zeroed balance", async () => {
    const kept = createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    const voided = createSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });
    voidSale(db, { businessId }, voided.id);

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
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();
    createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: dayStart + 1000, items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" });

    const result = await getSaleReport(db, { businessId: otherBusiness!.id, dateStart: dayStart, dateEnd: dayEnd });
    expect(result.rows).toHaveLength(0);
  });
});
