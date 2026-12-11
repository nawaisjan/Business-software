import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { recordSalePayment } from "./record-sale-payment";
import { voidSale } from "./void-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";

describe("voidSale (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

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

  it("reverses stock, party balance, and cash received for a fully paid credit sale", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-2);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    const voided = await voidSale(db, { businessId }, sale.id);

    expect(voided.voidedAt).not.toBeNull();
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("also reverses a payment collected later via recordSalePayment", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    await recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: Date.now() });
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    await voidSale(db, { businessId }, sale.id);

    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("reverses stock and cash for a walk-in (no-party) sale without touching any party ledger", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "pos" },
    );

    await voidSale(db, { businessId }, sale.id);

    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("refuses to void the same sale twice", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await voidSale(db, { businessId }, sale.id);
    await expect(voidSale(db, { businessId }, sale.id)).rejects.toThrow();
  });

  it("throws for a sale that doesn't belong to the given business", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });

    await expect(voidSale(db, { businessId: otherBusiness!.id }, sale.id)).rejects.toThrow();
  });
});
