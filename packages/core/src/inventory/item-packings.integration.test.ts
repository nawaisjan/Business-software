import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  accounts,
  businesses,
  parties,
  itemPackings,
  items,
  saleItems,
  purchaseItems,
  units,
  warehouses,
} from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, isMysql } from "../lib/db";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { listItemPacks } from "./item-packings";
import { findItemByCode } from "./find-item-by-code";
import { getStockLevel } from "./get-stock-level";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { getReturnableSale } from "../returns/get-returnable-sale";

describe("item packs (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let piece: string;
  let carton: string;
  let box: string;
  let customerId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "wholesale" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    piece = (await insertRow(db, units, { businessId, name: "Piece" })).id;
    carton = (await insertRow(db, units, { businessId, name: "Carton" })).id;
    box = (await insertRow(db, units, { businessId, name: "Box" })).id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Mills", type: "supplier" })).id;
  });

  const newItem = (packs: { unitId: string; factor: number; barcode?: string }[], sku?: string) =>
    createItem(db, { businessId, warehouseId }, { name: "Biscuit", sku, salePrice: 10, unitId: piece, openingStock: 0, packs });
  const base = () => ({ name: "Biscuit", salePrice: 10, unitId: piece });

  it("saves packs with the item, then edits, adds and archives them to match the form", async () => {
    const item = await newItem([{ unitId: carton, factor: 12, barcode: "C-1" }]);
    const [first] = await listItemPacks(db, businessId);
    expect(first).toMatchObject({ itemId: item.id, unitName: "Carton", factor: 12, barcode: "C-1" });

    // Carton becomes 24, Box 6 is added.
    await updateItem(db, { businessId }, item.id, {
      ...base(),
      packs: [
        { id: first!.id, unitId: carton, factor: 24 },
        { unitId: box, factor: 6 },
      ],
    });
    expect((await listItemPacks(db, businessId)).map((p) => [p.unitName, p.factor, p.barcode])).toEqual([
      ["Box", 6, null],
      ["Carton", 24, null],
    ]);

    // Packs left out of the form are archived, never deleted; leaving `packs` out changes nothing.
    await updateItem(db, { businessId }, item.id, { ...base(), packs: [{ unitId: box, factor: 6, id: undefined }] });
    await updateItem(db, { businessId }, item.id, base());
    expect((await listItemPacks(db, businessId)).map((p) => p.unitName)).toEqual(["Box"]);
    const all = await db.select().from(itemPackings).where(eq(itemPackings.itemId, item.id));
    expect(all.filter((p) => p.archivedAt != null)).toHaveLength(2);
  });

  it("refuses a pack in the item's own unit, the same unit twice, a size under 2 or not whole", async () => {
    await expect(newItem([{ unitId: piece, factor: 12 }])).rejects.toThrow("different unit");
    await expect(
      newItem([
        { unitId: carton, factor: 12 },
        { unitId: carton, factor: 24 },
      ]),
    ).rejects.toThrow("its own unit");
    await expect(newItem([{ unitId: carton, factor: 1 }])).rejects.toThrow();
    await expect(newItem([{ unitId: carton, factor: 2.5 }])).rejects.toThrow();
    // Nothing half-saved: the item went with its packs.
    expect(await db.select().from(items)).toHaveLength(0);
  });

  it("a cloth pack can hold parts (1 Thaan = 22.5 Gaz): saved, sold and kept on the bill exactly", async () => {
    const gaz = (await insertRow(db, units, { businessId, name: "Gaz", decimals: 2 })).id;
    const thaan = (await insertRow(db, units, { businessId, name: "Thaan" })).id;
    const cloth = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Lawn", salePrice: 300, unitId: gaz, openingStock: 0, packs: [{ unitId: thaan, factor: 22.5 }] },
    );
    const [pack] = (await listItemPacks(db, businessId)).filter((p) => p.itemId === cloth.id);
    expect(pack!.factor).toBe(22.5);
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-T" },
      {
        partyId: customerId,
        date: Date.now(),
        channel: "invoice",
        items: [{ itemId: cloth.id, qty: 45, unitPrice: 300, packingId: pack!.id }],
      },
    );
    expect(await getStockLevel(db, { businessId, itemId: cloth.id, warehouseId })).toBe(-45);
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines[0]).toMatchObject({ qty: 45, unitName: "Thaan", unitFactor: 22.5, lineTotal: 1350000 });
    // A pack can't have finer parts than its item's unit (Gaz takes 2 decimals).
    await expect(
      updateItem(db, { businessId }, cloth.id, {
        name: "Lawn",
        salePrice: 300,
        unitId: gaz,
        packs: [{ id: pack!.id, unitId: thaan, factor: 22.555 }],
      }),
    ).rejects.toThrow("at most 2 decimals of Gaz");
  });

  it("refuses another shop's unit and a barcode that belongs to another item or pack", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    const theirs = await insertRow(db, units, { businessId: other.id, name: "Crate" });
    await expect(newItem([{ unitId: theirs.id, factor: 12 }])).rejects.toThrow("no longer exists");

    await insertRow(db, items, { businessId, name: "Tea", sku: "111", salePrice: 1 });
    await expect(newItem([{ unitId: carton, factor: 12, barcode: "111" }])).rejects.toThrow("already belongs to Tea");
    await newItem([{ unitId: carton, factor: 12, barcode: "222" }]);
    await expect(
      createItem(
        db,
        { businessId, warehouseId },
        { name: "Rusk", salePrice: 1, unitId: piece, openingStock: 0, packs: [{ unitId: box, factor: 6, barcode: "222" }] },
      ),
    ).rejects.toThrow("already belongs to Biscuit");
  });

  it("a sale in cartons takes 12 pieces each and the bill keeps the pack, even after the pack changes", async () => {
    const item = await newItem([{ unitId: carton, factor: 12 }]);
    const [pack] = await listItemPacks(db, businessId);
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      {
        partyId: customerId,
        date: Date.now(),
        channel: "invoice",
        items: [{ itemId: item.id, qty: 24, unitPrice: 10, packingId: pack!.id }],
      },
    );
    expect(await getStockLevel(db, { businessId, itemId: item.id, warehouseId })).toBe(-24);

    // The pack is resized later: the old bill still reads "2 Carton of 12".
    await updateItem(db, { businessId }, item.id, { ...base(), packs: [{ id: pack!.id, unitId: carton, factor: 24 }] });
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines[0]).toMatchObject({ qty: 24, unitName: "Carton", unitFactor: 12, lineTotal: 24000 });
    // A return counts pieces (5 out of a carton is fine) but shows how the line was sold.
    const returnable = await getReturnableSale(db, businessId, sale.id);
    expect(returnable!.lines[0]).toMatchObject({ soldQty: 24, remainingQty: 24, unitName: "Carton", unitFactor: 12 });

    // A line with no pack carries the item's own unit ("3 Piece").
    const plain = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-2" },
      { partyId: customerId, date: Date.now(), channel: "invoice", items: [{ itemId: item.id, qty: 3, unitPrice: 10 }] },
    );
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, plain.id));
    expect(line).toMatchObject({ unitName: "Piece", unitFactor: 1 });

    // The item's unit changes later: the old bill still reads "3 Piece".
    await updateItem(db, { businessId }, item.id, { ...base(), unitId: box, packs: [] });
    expect((await getSaleDetail(db, { businessId, saleId: plain.id }))!.lines[0]).toMatchObject({ unitName: "Piece" });
  });

  it("an item with no unit, and a custom line, have no unit on the bill", async () => {
    const item = await createItem(db, { businessId, warehouseId }, { name: "Loose", salePrice: 10, openingStock: 0 });
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-3" },
      {
        partyId: customerId,
        date: Date.now(),
        channel: "pos",
        items: [
          { itemId: item.id, qty: 1, unitPrice: 10 },
          { name: "Plastic bag", qty: 1, unitPrice: 5 },
        ],
      },
    );
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines.map((l) => [l.unitName, l.unitFactor])).toEqual([
      [null, 1],
      [null, 1],
    ]);
  });

  it("a purchase keeps its pack; a pack of another item is refused and nothing is saved", async () => {
    const item = await newItem([{ unitId: carton, factor: 12 }]);
    const other = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Rusk", salePrice: 1, unitId: piece, openingStock: 0, packs: [{ unitId: box, factor: 6 }] },
    );
    const packs = await listItemPacks(db, businessId);
    const carton12 = packs.find((p) => p.itemId === item.id)!;
    const rusk6 = packs.find((p) => p.itemId === other.id)!;

    const purchase = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId: item.id, qty: 36, unitCost: 5, packingId: carton12.id }] },
    );
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id));
    expect(line).toMatchObject({ qty: 36, unitName: "Carton", unitFactor: 12 });

    await expect(
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: "INV-9" },
        {
          partyId: customerId,
          date: Date.now(),
          channel: "invoice",
          items: [{ itemId: item.id, qty: 6, unitPrice: 10, packingId: rusk6.id }],
        },
      ),
    ).rejects.toThrow("no longer exists");
    expect(await getStockLevel(db, { businessId, itemId: item.id, warehouseId })).toBe(36);
  });

  it("a purchase in cartons is priced per carton: the bill matches the supplier's to the paisa", async () => {
    const item = await newItem([{ unitId: carton, factor: 12 }]);
    const [carton12] = await listItemPacks(db, businessId);
    // 2 cartons at Rs 1,000 each: Rs 83.33… a piece, which no whole paisa matches.
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId },
      {
        partyId: supplierId,
        date: Date.now(),
        items: [{ itemId: item.id, qty: 24, unitCost: 1000 / 12, packingId: carton12!.id }],
      },
    );
    expect(purchase.total).toBe(200_000);
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id));
    expect(line).toMatchObject({ qty: 24, unitFactor: 12, lineTotal: 200_000, unitCost: 8333 });

    // Not whole cartons (qty 18 in a carton line): priced per piece, as before.
    const odd = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId: item.id, qty: 18, unitCost: 5, packingId: carton12!.id }] },
    );
    expect(odd.total).toBe(9_000);
  });

  it("a sale in cartons is priced per carton too", async () => {
    const item = await newItem([{ unitId: carton, factor: 12 }]);
    const [carton12] = await listItemPacks(db, businessId);
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId: item.id, qty: 48, unitCost: 5 }] },
    );
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-C" },
      {
        partyId: customerId,
        date: Date.now(),
        channel: "invoice",
        items: [{ itemId: item.id, qty: 24, unitPrice: 1000 / 12, packingId: carton12!.id }],
      },
    );
    expect(sale.total).toBe(200_000);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    expect(line).toMatchObject({ qty: 24, unitFactor: 12, lineTotal: 200_000 });
  });

  it("the upgrade turns an item's old second unit into its first pack, with the item's id (same on every till)", async (ctx) => {
    if (isMysql(db)) ctx.skip(); // the same SQL runs on MariaDB; executed here through SQLite's own client
    const item = await insertRow(db, items, {
      businessId,
      name: "Old",
      salePrice: 1,
      unitId: piece,
      secondaryUnitId: carton,
      unitConversionFactor: 12,
    });
    await insertRow(db, items, {
      businessId,
      name: "No pack",
      salePrice: 1,
      unitId: piece,
      secondaryUnitId: box,
      unitConversionFactor: 1,
    });
    const migration = readFileSync(new URL("../../../db/migrations/0040_backfill_item_packings.sql", import.meta.url), "utf8");
    (db as unknown as { $client: { exec: (sql: string) => void } }).$client.exec(migration);
    const packs = await listItemPacks(db, businessId);
    expect(packs).toEqual([{ id: item.id, itemId: item.id, unitId: carton, unitName: "Carton", factor: 12, barcode: null }]);
  });
  it("a scanned code finds the item by its own code, or the pack by its barcode (not an archived pack)", async () => {
    const item = await newItem([{ unitId: carton, factor: 12, barcode: "CTN-1" }], "PC-1");
    expect(await findItemByCode(db, businessId, "PC-1")).toMatchObject({ item: { id: item.id }, pack: null });
    expect(await findItemByCode(db, businessId, "CTN-1")).toMatchObject({
      item: { id: item.id },
      pack: { unitName: "Carton", factor: 12 },
    });
    expect(await findItemByCode(db, businessId, "nope")).toBeNull();
    await updateItem(db, { businessId }, item.id, { ...base(), packs: [] });
    expect(await findItemByCode(db, businessId, "CTN-1")).toBeNull();
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    expect(await findItemByCode(db, other.id, "PC-1")).toBeNull();
  });
});
