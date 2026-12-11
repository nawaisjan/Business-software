import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, sales } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { replaceSale } from "./replace-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";

describe("replaceSale (integration)", () => {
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
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  function original() {
    return createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 400, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
  }

  it("voids the original and posts the corrected sale; all ledgers reflect only the new sale", async () => {
    const first = await original();

    const replacement = await replaceSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2", amountReceived: 300, receivingAccountId: cashAccountId },
      first.id,
      { partyId, date: Date.now(), items: [{ itemId, qty: 3, unitPrice: 500 }], channel: "invoice" },
    );

    const firstAfter = (await db.select().from(sales).where(eq(sales.id, first.id)))[0]!;
    expect(firstAfter.voidedAt).not.toBeNull();
    expect(replacement.voidedAt).toBeNull();
    expect(await getStockLevel(db, { businessId, itemId })).toBe(-3);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(150000 - 30000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(30000);
  });

  it("leaves the original untouched when the corrected sale is invalid", async () => {
    const first = await original();

    await expect(
      replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, first.id, {
        partyId,
        date: Date.now(),
        items: [],
        channel: "invoice",
      }),
    ).rejects.toThrow();

    const firstAfter = (await db.select().from(sales).where(eq(sales.id, first.id)))[0]!;
    expect(firstAfter.voidedAt).toBeNull();
    expect(await getStockLevel(db, { businessId, itemId })).toBe(-2);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(100000 - 40000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(40000);
  });

  it("rolls back the new sale when the original was already voided", async () => {
    const first = await original();
    await voidSale(db, { businessId }, first.id);
    const salesBefore = (await db.select().from(sales)).length;

    await expect(
      replaceSale(db, { businessId, warehouseId, invoiceNumber: "INV-2" }, first.id, {
        partyId,
        date: Date.now(),
        items: [{ itemId, qty: 1, unitPrice: 500 }],
        channel: "invoice",
      }),
    ).rejects.toThrow(/already been voided/);

    expect((await db.select().from(sales)).length).toBe(salesBefore);
    expect(await getStockLevel(db, { businessId, itemId })).toBe(0);
  });

  it("refuses to replace a sale from another business", async () => {
    const first = await original();
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });

    await expect(
      replaceSale(db, { businessId: other!.id, warehouseId, invoiceNumber: "X-1" }, first.id, {
        partyId: null,
        date: Date.now(),
        items: [{ itemId, qty: 1, unitPrice: 500 }],
        channel: "invoice",
      }),
    ).rejects.toThrow(/not found/i);
    expect((await db.select().from(sales).where(eq(sales.id, first.id)))[0]!.voidedAt).toBeNull();
  });
});
