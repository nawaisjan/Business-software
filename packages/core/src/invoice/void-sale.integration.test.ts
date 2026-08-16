import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { recordSalePayment } from "./record-sale-payment";
import { voidSale } from "./void-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

describe("voidSale (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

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

  it("reverses stock, party balance, and cash received for a fully paid credit sale", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-2);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    const voided = voidSale(db, { businessId }, sale.id);

    expect(voided.voidedAt).not.toBeNull();
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("also reverses a payment collected later via recordSalePayment", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: Date.now() });
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    voidSale(db, { businessId }, sale.id);

    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("reverses stock and cash for a walk-in (no-party) sale without touching any party ledger", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "pos" },
    );

    voidSale(db, { businessId }, sale.id);

    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("refuses to void the same sale twice", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    voidSale(db, { businessId }, sale.id);
    expect(() => voidSale(db, { businessId }, sale.id)).toThrow();
  });

  it("throws for a sale that doesn't belong to the given business", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();

    expect(() => voidSale(db, { businessId: otherBusiness!.id }, sale.id)).toThrow();
  });
});
