import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

describe("createSale (integration)", () => {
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

  it("an unpaid credit sale only affects the party's khata, never cash-in-hand", async () => {
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-2);
  });

  it("a fully paid cash sale increases cash-in-hand and leaves no receivable", async () => {
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("a walk-in cash sale (no party) still increases cash-in-hand", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(sale.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("throws if amountReceived is set without a receivingAccountId", () => {
    expect(() =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 500 },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
      ),
    ).toThrow();
  });

  it("a partial payment leaves the remainder on the party's balance", async () => {
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(60000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(40000);
  });

  it("rejects a sale with zero items", () => {
    expect(() =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-1" },
        { partyId, date: Date.now(), items: [], channel: "invoice" },
      ),
    ).toThrow();
  });
});

