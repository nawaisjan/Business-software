import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, sales, ledgerEvents } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { recordSalePayment } from "./record-sale-payment";
import { voidSale } from "./void-sale";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";

describe("recordSalePayment (integration)", () => {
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

  it("collects a full payment on a previously-unpaid sale and reduces the party's balance", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000);

    const updated = await recordSalePayment(
      db,
      { businessId },
      {
        saleId: sale.id,
        amount: 1000,
        accountId: cashAccountId,
        date: Date.now(),
      },
    );

    expect(updated.paymentStatus).toBe("paid");
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("marks partial when only part of the balance is collected", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    const updated = await recordSalePayment(
      db,
      { businessId },
      {
        saleId: sale.id,
        amount: 400,
        accountId: cashAccountId,
        date: Date.now(),
      },
    );

    expect(updated.paymentStatus).toBe("partial");
  });

  it("collects on an older unpaid walk-in sale without touching any party ledger", async () => {
    // New walk-in sales must be paid in full (createSale rejects credit to nobody), but
    // databases from earlier versions can still hold unpaid walk-in sales; collecting on
    // them must keep working. Inserted directly, the way those versions stored them.
    const sale = await insertRow(db, sales, {
      businessId,
      invoiceNumber: "OLD-1",
      partyId: null,
      date: Date.now(),
      subtotal: 100000,
      total: 100000,
      paymentStatus: "unpaid",
      channel: "pos",
    });
    if (!sale) throw new Error("insert failed");

    const updated = await recordSalePayment(
      db,
      { businessId },
      {
        saleId: sale.id,
        amount: 1000,
        accountId: cashAccountId,
        date: Date.now(),
      },
    );

    expect(updated.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
    expect(await db.select().from(ledgerEvents)).toHaveLength(0);
  });

  it("rejects a payment on a voided sale and leaves the ledgers untouched", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    await voidSale(db, { businessId }, sale.id);

    await expect(
      recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: Date.now() }),
    ).rejects.toThrow(/voided/);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("rejects a payment larger than the remaining balance", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    await expect(recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 601, accountId: cashAccountId, date: Date.now() })).rejects.toThrow(
      /remaining balance/,
    );

    // Exactly the remaining 600 is still allowed.
    const updated = await recordSalePayment(
      db,
      { businessId },
      {
        saleId: sale.id,
        amount: 600,
        accountId: cashAccountId,
        date: Date.now(),
      },
    );
    expect(updated.paymentStatus).toBe("paid");
  });

  it("rejects any payment on a sale that's already fully paid", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );

    await expect(recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1, accountId: cashAccountId, date: Date.now() })).rejects.toThrow(
      /already fully paid/,
    );
  });

  it("throws for a sale that doesn't belong to the given business", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });

    await expect(
      recordSalePayment(
        db,
        { businessId: otherBusiness!.id },
        {
          saleId: sale.id,
          amount: 100,
          accountId: cashAccountId,
          date: Date.now(),
        },
      ),
    ).rejects.toThrow();
  });
});
