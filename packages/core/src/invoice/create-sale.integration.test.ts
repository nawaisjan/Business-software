import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";

describe("createSale (integration)", () => {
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

  it("an unpaid credit sale only affects the party's khata, never cash-in-hand", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-2);
  });

  it("a fully paid cash sale increases cash-in-hand and leaves no receivable", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("a walk-in cash sale (no party) still increases cash-in-hand", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(sale.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);
  });

  it("throws if amountReceived is set without a receivingAccountId", async () => {
    await expect(
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 500 },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
      ),
    ).rejects.toThrow();
  });

  it("a partial payment leaves the remainder on the party's balance", async () => {
    await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(60000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(40000);
  });

  it("rejects a sale with zero items", async () => {
    await expect(
      createSale(db, { businessId, warehouseId, invoiceNumber: "INV-1" }, { partyId, date: Date.now(), items: [], channel: "invoice" }),
    ).rejects.toThrow();
  });
});
