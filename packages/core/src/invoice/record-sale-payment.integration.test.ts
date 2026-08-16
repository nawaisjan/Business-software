import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { recordSalePayment } from "./record-sale-payment";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

describe("recordSalePayment (integration)", () => {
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

  it("collects a full payment on a previously-unpaid sale and reduces the party's balance", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000);

    const updated = recordSalePayment(db, { businessId }, {
      saleId: sale.id,
      amount: 1000,
      accountId: cashAccountId,
      date: Date.now(),
    });

    expect(updated.paymentStatus).toBe("paid");
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("marks partial when only part of the balance is collected", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    const updated = recordSalePayment(db, { businessId }, {
      saleId: sale.id,
      amount: 400,
      accountId: cashAccountId,
      date: Date.now(),
    });

    expect(updated.paymentStatus).toBe("partial");
  });

  it("doesn't touch the party ledger for a walk-in (no-party) sale", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "pos" },
    );

    const updated = recordSalePayment(db, { businessId }, {
      saleId: sale.id,
      amount: 1000,
      accountId: cashAccountId,
      date: Date.now(),
    });

    expect(updated.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("throws for a sale that doesn't belong to the given business", async () => {
    const sale = createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    const [otherBusiness] = await db.insert(businesses).values({ name: "Other Shop", businessType: "retail" }).returning();

    expect(() =>
      recordSalePayment(db, { businessId: otherBusiness!.id }, {
        saleId: sale.id,
        amount: 100,
        accountId: cashAccountId,
        date: Date.now(),
      }),
    ).toThrow();
  });
});
