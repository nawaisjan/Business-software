import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  accounts,
  businesses,
  items,
  parties,
  purchases,
  sales,
  saleItems,
  saleReturnItems,
  stockLedger,
  units,
  warehouses,
} from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { adjustItemStock } from "./adjust-item-stock";
import { listItemPacks } from "./item-packings";
import { getStockLevel } from "./get-stock-level";
import { getReorderList } from "./get-reorder-list";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { createSaleReturn } from "../returns/create-sale-return";
import { getStockSummary } from "../reports/get-stock-summary";
import { replaceSale } from "../invoice/replace-sale";
import { updateStockSettings } from "../settings/update-business-profile";

describe("service items (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let piece: string;
  let carton: string;
  let customerId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    piece = (await insertRow(db, units, { businessId, name: "Piece" })).id;
    carton = (await insertRow(db, units, { businessId, name: "Carton" })).id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Mills", type: "supplier" })).id;
  });

  const repair = () =>
    createItem(
      db,
      { businessId, warehouseId },
      { name: "Repair", salePrice: 500, isService: true, minStockAlert: 5, openingStock: 0 },
    );
  const phone = (openingStock = 0) =>
    createItem(
      db,
      { businessId, warehouseId },
      { name: "Phone", salePrice: 1000, purchasePrice: 600, unitId: piece, openingStock },
    );
  const sell = (lines: { itemId: string; qty: number; unitPrice: number }[]) =>
    createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { partyId: customerId, date: Date.now(), channel: "invoice", items: lines },
    );
  const rowsOf = async (itemId: string) => db.select().from(stockLedger).where(eq(stockLedger.itemId, itemId));

  it("a new service keeps no low-stock alert; opening stock and packs are refused", async () => {
    const item = await repair();
    expect(item).toMatchObject({ isService: true, minStockAlert: null });
    await expect(
      createItem(db, { businessId, warehouseId }, { name: "Fitting", salePrice: 100, isService: true, openingStock: 3 }),
    ).rejects.toThrow("can't have opening stock");
    await expect(
      createItem(
        db,
        { businessId, warehouseId },
        {
          name: "Fitting",
          salePrice: 100,
          isService: true,
          unitId: piece,
          openingStock: 0,
          packs: [{ unitId: carton, factor: 12 }],
        },
      ),
    ).rejects.toThrow("has no packs");
    // New items are products unless asked.
    expect((await phone()).isService).toBe(false);
  });

  it("selling a service moves no stock and costs nothing; the product on the same bill moves as usual", async () => {
    const service = await repair();
    const product = await phone(5);
    const sale = await sell([
      { itemId: service.id, qty: 2, unitPrice: 500 },
      { itemId: product.id, qty: 1, unitPrice: 1000 },
    ]);
    expect(await rowsOf(service.id)).toEqual([]);
    expect(await getStockLevel(db, { businessId, itemId: product.id, warehouseId })).toBe(4);
    const lines = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    expect(lines.find((l) => l.itemId === service.id)).toMatchObject({ unitCost: 0, costTotal: 0 });
    expect(lines.find((l) => l.itemId === product.id)!.costTotal).toBe(60000);
  });

  it("returning a service gives money back but never puts it back in stock", async () => {
    const service = await repair();
    const sale = await sell([{ itemId: service.id, qty: 1, unitPrice: 500 }]);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: sale.id, date: Date.now(), refundMethod: "khata", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    expect(await rowsOf(service.id)).toEqual([]);
    const [returned] = await db.select().from(saleReturnItems).where(eq(saleReturnItems.itemId, service.id));
    expect(returned!.restock).toBe(false);
  });

  it("a purchase with a service is refused and nothing is saved; so is stock in / out", async () => {
    const service = await repair();
    await expect(
      createPurchase(
        db,
        { businessId, warehouseId },
        { partyId: supplierId, date: Date.now(), items: [{ itemId: service.id, qty: 1, unitCost: 100 }] },
      ),
    ).rejects.toThrow("Repair is a service, not stock. Record what you paid for it under Expenses.");
    expect(await db.select().from(purchases)).toEqual([]);
    await expect(
      adjustItemStock(
        db,
        { businessId },
        { itemId: service.id, warehouseId, direction: "in", qty: 1, reason: "found", date: Date.now() },
      ),
    ).rejects.toThrow("Repair is a service: it has no stock.");
  });

  it("a product becomes a service only once its stock is zero; its packs are archived; and back again", async () => {
    const product = await phone(2);
    await updateItem(db, { businessId }, product.id, {
      name: "Phone",
      salePrice: 1000,
      unitId: piece,
      packs: [{ unitId: carton, factor: 10 }],
    });
    const base = { name: "Phone", salePrice: 1000, unitId: piece };
    await expect(updateItem(db, { businessId }, product.id, { ...base, isService: true })).rejects.toThrow(
      "Phone still has 2 in stock. Bring its stock to zero first",
    );
    await adjustItemStock(
      db,
      { businessId },
      { itemId: product.id, warehouseId, direction: "out", qty: 2, reason: "lost", date: Date.now() },
    );
    const service = await updateItem(db, { businessId }, product.id, { ...base, isService: true, minStockAlert: 3 });
    expect(service).toMatchObject({ isService: true, minStockAlert: null });
    expect(await listItemPacks(db, businessId)).toEqual([]);
    // Leaving isService out keeps it a service.
    expect((await updateItem(db, { businessId }, product.id, base)).isService).toBe(true);
    expect((await updateItem(db, { businessId }, product.id, { ...base, isService: false })).isService).toBe(false);
  });

  it("a service is never low or out of stock, and stays out of the stock summary", async () => {
    const service = await repair();
    await phone(0);
    const reorder = await getReorderList(db, businessId);
    expect(reorder.map((r) => r.name)).toEqual(["Phone"]);
    const summary = await getStockSummary(db, businessId);
    expect(summary.rows.map((r) => r.id)).not.toContain(service.id);
    expect(summary.totalItems).toBe(1);
    const [row] = await db.select().from(items).where(eq(items.id, service.id));
    expect(row!.isService).toBe(true);
  });
});

describe("stop sale when stock would go below zero (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let main: string;
  let godown: string;
  let cashId: string;
  let chai: string;
  let repairId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    main = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    godown = (await insertRow(db, warehouses, { businessId, name: "Godown" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    chai = (
      await createItem(
        db,
        { businessId, warehouseId: main },
        { name: "Chai", salePrice: 200, purchasePrice: 150, openingStock: 3 },
      )
    ).id;
    repairId = (
      await createItem(
        db,
        { businessId, warehouseId: main },
        { name: "Repair", salePrice: 500, isService: true, openingStock: 0 },
      )
    ).id;
  });

  const ctx = () => ({ businessId, warehouseId: main, cashAccountId: cashId });
  const sale = (lines: { itemId: string; qty: number }[]) => ({
    partyId: null,
    date: Date.now(),
    channel: "pos" as const,
    items: lines.map((l) => ({ ...l, unitPrice: 100 })),
    payments: [{ accountId: cashId, amount: lines.reduce((s, l) => s + l.qty * 100, 0) }],
  });
  const sell = (lines: { itemId: string; qty: number }[]) => createSale(db, ctx(), sale(lines));
  const turnOn = () => updateStockSettings(db, businessId, { stopSaleBelowZero: true });
  const stock = () => getStockLevel(db, { businessId, itemId: chai, warehouseId: main });

  it("off by default: selling into minus is allowed", async () => {
    await sell([{ itemId: chai, qty: 5 }]);
    expect(await stock()).toBe(-2);
  });

  it("on: more than the warehouse has is refused (lines of one item add up) and nothing is saved", async () => {
    await turnOn();
    await expect(sell([{ itemId: chai, qty: 5 }])).rejects.toThrow("Chai: only 3 in stock, this bill sells 5.");
    await expect(
      sell([
        { itemId: chai, qty: 2 },
        { itemId: chai, qty: 2 },
      ]),
    ).rejects.toThrow("only 3 in stock, this bill sells 4");
    expect(await db.select().from(sales)).toEqual([]);
    expect(await stock()).toBe(3);
    // Exactly what's left is fine; then it's out of stock.
    await sell([{ itemId: chai, qty: 3 }]);
    await expect(sell([{ itemId: chai, qty: 1 }])).rejects.toThrow("Chai is out of stock.");
  });

  it("on: a service is never stopped, and another warehouse's stock doesn't count", async () => {
    await turnOn();
    await sell([{ itemId: repairId, qty: 4 }]);
    await adjustItemStock(
      db,
      { businessId },
      { itemId: chai, warehouseId: godown, direction: "in", qty: 10, reason: "found", date: Date.now() },
    );
    await expect(sell([{ itemId: chai, qty: 4 }])).rejects.toThrow("only 3 in stock");
  });

  it("on: editing a sale counts its own goods as back on the shelf first", async () => {
    await turnOn();
    const first = await sell([{ itemId: chai, qty: 3 }]);
    await replaceSale(db, ctx(), first.id, sale([{ itemId: chai, qty: 3 }]));
    expect(await stock()).toBe(0);
  });
});
