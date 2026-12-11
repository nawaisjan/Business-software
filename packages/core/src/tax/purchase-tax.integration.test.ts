import { describe, it, expect, beforeEach } from "vitest";
import { and, asc, eq, sum } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, purchaseItems, ledgerEvents, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { updateItem } from "../inventory/update-item";
import { listTaxTypes, updateTaxSettings } from "./tax-types";

describe("sales tax on a purchase (input tax) (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let supplierId: string;
  let soapId: string;
  let oilId: string;
  const now = Date.now();

  const buy = (unitCost: number, pricesIncludeTax?: boolean) =>
    createPurchase(
      db,
      { businessId, warehouseId },
      {
        partyId: supplierId,
        date: now,
        pricesIncludeTax,
        items: [
          { itemId: soapId, qty: 10, unitCost },
          { itemId: oilId, qty: 2, unitCost: 500 },
        ],
      },
    );
  const linesOf = (purchaseId: string) =>
    db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchaseId)).orderBy(asc(purchaseItems.position));
  const stockValue = async (itemId: string) =>
    Number(
      (
        await db
          .select({ v: sum(stockLedger.valueDelta) })
          .from(stockLedger)
          .where(eq(stockLedger.itemId, itemId))
      )[0]?.v ?? 0,
    );
  const owed = async (purchaseId: string) =>
    (
      await db
        .select()
        .from(ledgerEvents)
        .where(and(eq(ledgerEvents.refId, purchaseId), eq(ledgerEvents.refType, "purchase")))
    )[0]!.amountDelta;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
    oilId = (await insertRow(db, items, { businessId, name: "Cooking oil", salePrice: 60000 })).id;
  });

  it("a shop without sales tax: no tax, the stock costs what was paid", async () => {
    const p = await buy(100);
    expect(p).toMatchObject({ total: 200000, tax: 0, pricesIncludeTax: null });
    expect((await linesOf(p.id)).map((l) => [l.lineTotal, l.taxRate, l.tax, l.amount])).toEqual([
      [100000, null, 0, 100000],
      [100000, null, 0, 100000],
    ]);
    expect(await stockValue(soapId)).toBe(100000);
    expect(await owed(p.id)).toBe(-200000);
  });

  async function taxOn() {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: true });
    const printed = (await listTaxTypes(db, { businessId })).find((t) => t.name === "Already in printed price")!.id;
    await updateItem(db, { businessId }, oilId, { name: "Cooking oil", salePrice: 600, taxTypeId: printed });
  }

  it("supplier's prices with tax on top: the tax is added to what's owed, but not to the stock's cost", async () => {
    await taxOn();
    const p = await buy(100, false);
    // Soap 10 × Rs 100 + 18% = Rs 1,180; oil's tax was paid by its maker: Rs 1,000 as it is.
    expect(p).toMatchObject({ total: 218000, tax: 18000, pricesIncludeTax: false });
    expect((await linesOf(p.id)).map((l) => [l.lineTotal, l.taxRate, l.taxKind, l.tax, l.amount])).toEqual([
      [100000, 1800, "charged", 18000, 118000],
      [100000, 1800, "paid_before", 0, 100000],
    ]);
    expect(await stockValue(soapId)).toBe(100000); // Rs 100 each, the claimable tax left out
    expect(await stockValue(oilId)).toBe(100000); // tax already paid by the maker can't be claimed: part of the cost
    expect(await owed(p.id)).toBe(-218000);
  });

  it("supplier's prices including tax: the bill stays what was typed; the stock costs it less the tax", async () => {
    await taxOn();
    const p = await buy(118, true);
    expect(p).toMatchObject({ total: 218000, tax: 18000, pricesIncludeTax: true });
    expect(await stockValue(soapId)).toBe(100000);
  });

  it("without a choice on the bill, the shop's setting is used", async () => {
    await taxOn(); // prices include tax
    const p = await buy(118);
    expect(p).toMatchObject({ tax: 18000, pricesIncludeTax: true, total: 218000 });
  });

  it("a cash purchase with no supplier must still be paid in full, tax included", async () => {
    await taxOn();
    const cash = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    const attempt = (amountPaid: number) =>
      createPurchase(
        db,
        { businessId, warehouseId, amountPaid, payingAccountId: cash },
        { partyId: null, date: now, pricesIncludeTax: false, items: [{ itemId: soapId, qty: 1, unitCost: 100 }] },
      );
    await expect(attempt(100)).rejects.toThrow("must be paid in full");
    expect(await attempt(118)).toMatchObject({ total: 11800, paymentStatus: "paid" });
  });
});
