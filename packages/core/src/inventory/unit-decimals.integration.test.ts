import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { businesses, warehouses, items, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { createSaleReturn } from "../returns/create-sale-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { saveItemListEntry } from "../item-lists/item-lists";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { adjustItemStock } from "./adjust-item-stock";
import { getStockLevel } from "./get-stock-level";
import { suggestUnitDecimals, fitsDecimals, roundQty } from "./unit-decimals";
import { insertRow } from "../lib/db";

// Units decide how many decimals a quantity may have: plans/research/selling-in-parts.md (step 2b).
describe("unit decimals", () => {
  it("guesses a new unit's decimals from its name", () => {
    expect(["Kg", " litre ", "Maund", "Gaz", "Feet", "Piece", "Strip", "Gram"].map(suggestUnitDecimals)).toEqual([
      3, 3, 3, 2, 2, 0, 0, 0,
    ]);
    expect(fitsDecimals(1.25, 2)).toBe(true);
    expect(fitsDecimals(1.255, 2)).toBe(false);
    expect(fitsDecimals(0.1 * 3, 1)).toBe(true);
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
  });

  it("gives existing units the same decimals in the database update as new units get", () => {
    const dbDir = path.dirname(createRequire(import.meta.url).resolve("@business-suite/db/package.json"));
    for (const folder of ["migrations", "migrations-mysql"]) {
      const file = readdirSync(path.join(dbDir, folder)).find((f) => /^\d+_pretty_unus\.sql$|^\d+_sour_ego\.sql$/.test(f))!;
      const sql = readFileSync(path.join(dbDir, folder, file), "utf8");
      for (const [, decimals, list] of sql.matchAll(/SET `decimals` = (\d) WHERE LOWER\(TRIM\(`name`\)\) IN \(([^)]*)\)/g)) {
        for (const name of list!.split(",").map((n) => n.trim().slice(1, -1)))
          expect([name, suggestUnitDecimals(name)]).toEqual([name, Number(decimals)]);
      }
    }
  });

  describe("on documents", () => {
    let db: Awaited<ReturnType<typeof createTestDb>>;
    let businessId: string;
    let warehouseId: string;
    let cashId: string;
    let kgId: string;

    beforeEach(async () => {
      db = await createTestDb();
      businessId = (await insertRow(db, businesses, { name: "Kiryana", businessType: "retail" }))!.id;
      warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
      cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
      kgId = (await saveItemListEntry(db, businessId, { kind: "units", name: "Kg" })).id;
    });

    const unit = async (name: string, decimals?: number) =>
      (await saveItemListEntry(db, businessId, { kind: "units", name, decimals })) as { id: string; decimals: number };
    const item = (name: string, unitId?: string, openingStock = 0) =>
      createItem(db, { businessId, warehouseId }, { name, salePrice: 100, unitId, openingStock });
    const sell = (itemId: string, qty: number) =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: `INV-${Math.random()}` },
        {
          partyId: null,
          date: Date.now(),
          items: [{ itemId, qty, unitPrice: 100 }],
          channel: "invoice",
          payments: [{ accountId: cashId, amount: Math.round(qty * 100 * 100) / 100 }],
        },
      );
    const stock = (itemId: string) => getStockLevel(db, { businessId, itemId, warehouseId });

    it("a new unit starts with decimals from its name, and can be set", async () => {
      expect((await unit("Strip")).decimals).toBe(0);
      expect((await unit("Gaz")).decimals).toBe(2);
      expect((await unit("Bundle", 1)).decimals).toBe(1);
    });

    it("sells 1.250 Kg; refuses parts of a whole-number unit and of an item without a unit", async () => {
      const sugar = await item("Sugar", kgId, 10);
      await sell(sugar.id, 1.25);
      expect(await stock(sugar.id)).toBe(8.75);

      const strip = await unit("Strip");
      const panadol = await item("Panadol", strip.id, 10);
      await expect(sell(panadol.id, 1.5)).rejects.toThrow(
        "“Panadol” sells in whole numbers (Strip). To sell parts, turn them on for Strip in Settings → Items.",
      );
      const loose = await item("Loose rice", undefined, 10);
      await expect(sell(loose.id, 0.5)).rejects.toThrow("“Loose rice” has no unit, so it sells in whole numbers.");

      const cloth = await item("Lawn", (await unit("Meter")).id, 10);
      await expect(sell(cloth.id, 2.125)).rejects.toThrow("“Lawn” takes at most 2 decimals (its unit is Meter).");
      await sell(cloth.id, 2.25);
      expect(await stock(cloth.id)).toBe(7.75);
    });

    it("opening stock and stock in/out take parts for a part unit only", async () => {
      const ghee = await item("Ghee", kgId, 12.5);
      expect(await stock(ghee.id)).toBe(12.5);
      await adjustItemStock(
        db,
        { businessId },
        { itemId: ghee.id, warehouseId, direction: "out", reason: "damaged", qty: 0.3, date: Date.now() },
      );
      await adjustItemStock(
        db,
        { businessId },
        { itemId: ghee.id, warehouseId, direction: "out", reason: "damaged", qty: 0.1, date: Date.now() },
      );
      expect(await stock(ghee.id)).toBe(12.1);
      await expect(item("Soap", (await unit("Piece")).id, 2.5)).rejects.toThrow("“Soap” sells in whole numbers (Piece).");
    });

    it("returns part of a part quantity, and says what is left", async () => {
      const sugar = await item("Sugar", kgId, 10);
      const sale = await sell(sugar.id, 1.5);
      const line = (await getReturnableSale(db, businessId, sale.id))!.lines[0]!;
      await createSaleReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
        {
          saleId: sale.id,
          date: Date.now(),
          refundMethod: "cash",
          lines: [{ saleItemId: line.saleItemId, qty: 0.2, restock: true }],
        },
      );
      expect((await getReturnableSale(db, businessId, sale.id))!.lines[0]!.remainingQty).toBe(1.3);
      expect(await stock(sugar.id)).toBe(8.7);
    });

    it("a unit can take more decimals any time, but not fewer once stock has parts", async () => {
      const sugar = await item("Sugar", kgId, 10);
      await expect(
        saveItemListEntry(db, businessId, { kind: "units", id: kgId, name: "Kg", decimals: 0 }),
      ).resolves.toMatchObject({ decimals: 0 });
      await saveItemListEntry(db, businessId, { kind: "units", id: kgId, name: "Kg", decimals: 3 });
      await sell(sugar.id, 1.5);
      await expect(saveItemListEntry(db, businessId, { kind: "units", id: kgId, name: "Kg", decimals: 0 })).rejects.toThrow(
        "Items in “Kg” already have parts in their stock or packs (like 1.5), so it can't take fewer decimals.",
      );
      await expect(
        saveItemListEntry(db, businessId, { kind: "units", id: kgId, name: "Kgs", decimals: 1 }),
      ).resolves.toMatchObject({ name: "Kgs", decimals: 1 });
      // A rename alone keeps the decimals.
      await expect(saveItemListEntry(db, businessId, { kind: "units", id: kgId, name: "Kg" })).resolves.toMatchObject({
        decimals: 1,
      });
    });

    it("an item with parts in its stock can't move to a whole-number unit", async () => {
      const sugar = await item("Sugar", kgId, 10);
      const bag = await unit("Bag");
      await updateItem(db, { businessId }, sugar.id, { name: "Sugar", salePrice: 100, unitId: bag.id });
      await updateItem(db, { businessId }, sugar.id, { name: "Sugar", salePrice: 100, unitId: kgId });
      await sell(sugar.id, 0.5);
      await expect(updateItem(db, { businessId }, sugar.id, { name: "Sugar", salePrice: 100, unitId: bag.id })).rejects.toThrow(
        "“Sugar” has parts in its stock or packs (like 1.5), so its unit must take parts too.",
      );
      expect((await db.select().from(items)).find((i) => i.id === sugar.id)!.unitId).toBe(kgId);
    });

    it("a pack with parts (1 Thaan = 22.5 Gaz) keeps its unit taking parts, unless the same save replaces the pack", async () => {
      const gaz = await unit("Gaz");
      const thaan = await unit("Thaan");
      const piece = await unit("Piece");
      const lawn = await createItem(
        db,
        { businessId, warehouseId },
        { name: "Lawn", salePrice: 300, unitId: gaz.id, openingStock: 0, packs: [{ unitId: thaan.id, factor: 22.5 }] },
      );
      await expect(saveItemListEntry(db, businessId, { kind: "units", id: gaz.id, name: "Gaz", decimals: 0 })).rejects.toThrow(
        "stock or packs",
      );
      await expect(updateItem(db, { businessId }, lawn.id, { name: "Lawn", salePrice: 300, unitId: piece.id })).rejects.toThrow(
        "stock or packs",
      );
      // Moving to Piece with a whole pack in the same save is fine; a pack of 22.5 Piece is not.
      await expect(
        updateItem(db, { businessId }, lawn.id, {
          name: "Lawn",
          salePrice: 300,
          unitId: piece.id,
          packs: [{ unitId: thaan.id, factor: 22.5 }],
        }),
      ).rejects.toThrow("A pack must hold a whole number of Piece.");
      await updateItem(db, { businessId }, lawn.id, {
        name: "Lawn",
        salePrice: 300,
        unitId: piece.id,
        packs: [{ unitId: thaan.id, factor: 20 }],
      });
    });
  });
});
