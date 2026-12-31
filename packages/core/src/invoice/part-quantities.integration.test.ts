import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, purchaseItems } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { createPurchase } from "./create-purchase";
import { getStockLevel } from "../inventory/get-stock-level";
import { insertRow } from "../lib/db";
import { saveItemListEntry } from "../item-lists/item-lists";
import { qtyForAmount } from "../inventory/unit-decimals";
import { saleSetsPrices } from "./sale-discount";

// Selling in parts (1.5 kg): plans/research/selling-in-parts.md. The online database once rounded 1.5 to 2.
describe("part quantities on bills", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let supplierId: string;
  let sugarId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Kiryana", businessType: "retail" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Wholesaler", type: "supplier" }))!.id;
    const kg = await saveItemListEntry(db, businessId, { kind: "units", name: "Kg" });
    sugarId = (await insertRow(db, items, { businessId, name: "Sugar", salePrice: 28000, unitId: kg.id }))!.id;
  });

  const ctx = () => ({ businessId, warehouseId });
  const sell = (qty: number, n: number) =>
    createSale(
      db,
      { ...ctx(), invoiceNumber: `INV-${n}` },
      {
        partyId: null,
        date: Date.now(),
        items: [{ itemId: sugarId, qty, unitPrice: 280 }],
        channel: "invoice",
        payments: [{ accountId: cashId, amount: Math.round(qty * 280 * 100) / 100 }],
      },
    );
  const buy = (qty: number) =>
    createPurchase(db, ctx(), { partyId: supplierId, date: Date.now(), items: [{ itemId: sugarId, qty, unitCost: 250 }] });

  it("a sale of 1.5 kg keeps 1.5 on the bill and takes 1.5 off stock", async () => {
    await sell(1.5, 1);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.itemId, sugarId));
    expect(line!.qty).toBe(1.5);
    expect(line!.lineTotal).toBe(42000);
    expect(await getStockLevel(db, { businessId, itemId: sugarId, warehouseId })).toBe(-1.5);
  });

  it("sold by rupees (Rs 100 of sugar): the bill line is exactly Rs 100, and a cashier may do it", async () => {
    const r = qtyForAmount(10000, 28000, 3)!;
    const items = [{ itemId: sugarId, qty: r.qty, unitPrice: r.unitPrice / 100 }];
    expect(await saleSetsPrices(db, businessId, { items })).toBe(false);
    await createSale(
      db,
      { ...ctx(), invoiceNumber: "INV-100" },
      { partyId: null, date: Date.now(), items, channel: "invoice", payments: [{ accountId: cashId, amount: 100 }] },
    );
    const [line] = await db.select().from(saleItems).where(eq(saleItems.itemId, sugarId));
    expect(line!.qty).toBe(0.357);
    expect(line!.lineTotal).toBe(10000);
  });

  it("a purchase of 2.25 kg keeps 2.25 on the bill and in stock", async () => {
    await buy(2.25);
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.itemId, sugarId));
    expect(line!.qty).toBe(2.25);
    expect(await getStockLevel(db, { businessId, itemId: sugarId, warehouseId })).toBe(2.25);
  });

  it("small parts add up exactly in stock (no 0.7000000000000001)", async () => {
    await buy(1);
    for (let n = 1; n <= 3; n++) await sell(0.1, n);
    expect(await getStockLevel(db, { businessId, itemId: sugarId, warehouseId })).toBe(0.7);
  });

  it("a quantity worked out on screen (0.1 × 3) is saved as 0.3", async () => {
    await sell(0.1 * 3, 1);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.itemId, sugarId));
    expect(line!.qty).toBe(0.3);
  });

  it("refuses more than 3 decimals instead of rounding them away", async () => {
    await expect(sell(1.2345, 1)).rejects.toThrow("Use at most 3 decimals in the quantity");
    await expect(buy(0.0004)).rejects.toThrow("Use at most 3 decimals in the quantity");
  });
});
