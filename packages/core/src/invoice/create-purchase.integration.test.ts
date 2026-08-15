import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createPurchase } from "./create-purchase";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

describe("createPurchase (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [warehouse] = await db.insert(warehouses).values({ businessId, name: "Main" }).returning();
    warehouseId = warehouse!.id;
    const [cashAccount] = await db.insert(accounts).values({ businessId, name: "Cash In Hand", type: "cash" }).returning();
    cashAccountId = cashAccount!.id;
    const [item] = await db.insert(items).values({ businessId, name: "Cup", salePrice: 50000, purchasePrice: 30000 }).returning();
    itemId = item!.id;
    const [supplier] = await db.insert(parties).values({ businessId, name: "Supplier Co", type: "supplier" }).returning();
    supplierId = supplier!.id;
  });

  it("increases stock and puts the full amount on the supplier's balance as payable when unpaid", async () => {
    createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(5);
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-150000);
  });

  it("a fully paid cash purchase decreases cash-in-hand and leaves no payable", async () => {
    createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 1500, payingAccountId: cashAccountId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-150000);
  });

  it("a cash purchase with no supplier on the bill still decreases cash-in-hand", async () => {
    const purchase = createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 1500, payingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(purchase.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-150000);
  });

  it("throws if amountPaid is set without a payingAccountId", () => {
    expect(() =>
      createPurchase(
        db,
        { businessId, warehouseId, amountPaid: 300 },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitCost: 300 }] },
      ),
    ).toThrow();
  });

  it("a partial payment leaves the remainder as payable", async () => {
    createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 900, payingAccountId: cashAccountId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-60000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-90000);
  });

  it("rejects a purchase with zero items", () => {
    expect(() =>
      createPurchase(db, { businessId, warehouseId }, { partyId: supplierId, date: Date.now(), items: [] }),
    ).toThrow();
  });
});
