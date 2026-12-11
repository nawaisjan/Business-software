import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, sales, purchases } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { createPurchase } from "./create-purchase";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyBalance } from "../ledger/get-party-balance";
import { insertRow } from "../lib/db";

/**
 * A walk-in sale (no customer) or a purchase with no supplier has no khata for unpaid
 * money to land on: it must be paid in full, and cash handed over above the total is
 * change given back — only the total may reach the cash account.
 */
describe("walk-in payments (integration)", () => {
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
    const cash = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cash!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 95000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  const saleLine = { itemId: "", qty: 1, unitPrice: 950 };

  it("rejects an unpaid walk-in sale and writes nothing", async () => {
    await expect(
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 0 },
        { partyId: null, date: Date.now(), items: [{ ...saleLine, itemId }], channel: "pos" },
      ),
    ).rejects.toThrow(/walk-in sale must be paid in full/);
    expect(await db.select().from(sales)).toHaveLength(0);
  });

  it("rejects a part-paid walk-in sale", async () => {
    await expect(
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 900, receivingAccountId: cashAccountId },
        { partyId: null, date: Date.now(), items: [{ ...saleLine, itemId }], channel: "pos" },
      ),
    ).rejects.toThrow(/paid in full/);
  });

  it("records only the bill total when a walk-in customer hands over more (change given back)", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ ...saleLine, itemId }], channel: "pos" },
    );
    expect(sale.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(95000);
  });

  it("still allows credit and overpayment (advance) for a sale with a customer", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 0 },
      { partyId, date: Date.now(), items: [{ ...saleLine, itemId }], channel: "invoice" },
    );
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2", amountReceived: 2000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ ...saleLine, itemId }], channel: "invoice" },
    );
    // Owed 950 + 950, paid 2000 → 100 advance (negative = business owes them).
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(-10000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(200000);
  });

  it("rejects an unpaid purchase with no supplier and writes nothing", async () => {
    await expect(
      createPurchase(db, { businessId, warehouseId, amountPaid: 0 }, { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitCost: 500 }] }),
    ).rejects.toThrow(/without a supplier must be paid in full/);
    expect(await db.select().from(purchases)).toHaveLength(0);
  });

  it("records only the purchase total when more cash is handed to a supplier-less purchase", async () => {
    await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 600, payingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitCost: 500 }] },
    );
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-50000);
  });
});
