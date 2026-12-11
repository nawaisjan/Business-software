import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { saleSetsPrices } from "../invoice/sale-discount";
import { setItemImage } from "./set-item-image";
import { setItemFavourite } from "./set-item-favourite";
import { listItemsWithStock } from "./list-items-with-stock";
import { listTopSellingItemIds } from "./list-top-selling-items";

/** What the till's product grid relies on (plans/research/pos-ui.md). */
describe("POS catalogue (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let tea: string;
  let rusk: string;
  let soap: string;
  let partyId: string;
  let n = 0;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    tea = (await insertRow(db, items, { businessId, name: "Tea", salePrice: 50000 }))!.id;
    rusk = (await insertRow(db, items, { businessId, name: "Rusk", salePrice: 20000 }))!.id;
    soap = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000 }))!.id;
    partyId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
  });

  const sell = (lines: [string, number][], date = Date.now()) =>
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: `INV-${++n}` },
      { partyId, date, channel: "pos", items: lines.map(([itemId, qty]) => ({ itemId, qty, unitPrice: 1 })) },
    );

  it("lists whether each item has a picture, without the picture itself", async () => {
    await setItemImage(db, { businessId }, { itemId: tea, image: Buffer.from([1, 2, 3]) });
    const listed = await listItemsWithStock(db, { businessId });
    expect(Object.fromEntries(listed.map((i) => [i.name, i.hasImage]))).toEqual({ Rusk: false, Soap: false, Tea: true });
    expect(listed[0]).not.toHaveProperty("image");
  });

  it("pins and unpins favourites, only within the business; an unchanged value isn't rewritten", async () => {
    expect(await setItemFavourite(db, { businessId }, { itemId: soap, favourite: true })).toEqual({
      id: soap,
      posFavourite: true,
    });
    const [before] = (await listItemsWithStock(db, { businessId })).filter((i) => i.id === soap);
    await setItemFavourite(db, { businessId }, { itemId: soap, favourite: true });
    const [after] = (await listItemsWithStock(db, { businessId })).filter((i) => i.id === soap);
    expect(after!.posFavourite).toBe(true);
    expect(after!.version).toBe(before!.version);
    await setItemFavourite(db, { businessId }, { itemId: soap, favourite: false });
    expect((await listItemsWithStock(db, { businessId })).find((i) => i.id === soap)!.posFavourite).toBe(false);

    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(setItemFavourite(db, { businessId: other }, { itemId: soap, favourite: true })).rejects.toThrow(
      "Item not found",
    );
  });

  it("ranks best sellers by quantity since the date, leaving out voided and older sales and other shops", async () => {
    const monthAgo = Date.now() - 30 * 86_400_000;
    await sell([
      [rusk, 5],
      [tea, 1],
    ]);
    await sell([[tea, 2]]);
    await sell([[soap, 50]], monthAgo - 1);
    const voided = await sell([[soap, 10]]);
    await voidSale(db, { businessId }, voided.id);
    expect(await listTopSellingItemIds(db, { businessId, since: monthAgo, limit: 10 })).toEqual([rusk, tea]);
    expect(await listTopSellingItemIds(db, { businessId, since: monthAgo, limit: 1 })).toEqual([rusk]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    expect(await listTopSellingItemIds(db, { businessId: other, since: 0, limit: 10 })).toEqual([]);
  });

  it("calls a bill discount or a line below the item's price a discount, but not a higher price", async () => {
    const line = (itemId: string, unitPrice: number) => ({ itemId, qty: 1, unitPrice });
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 500), line(rusk, 200)] })).toBe(false);
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 550)] })).toBe(false);
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 500), line(rusk, 199.99)] })).toBe(true);
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 500)], discountFlat: 1 })).toBe(true);
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 500)], discountPercent: 5 })).toBe(true);
    expect(await saleSetsPrices(db, businessId, { items: [line(tea, 500)], discountFlat: 0, discountPercent: 0 })).toBe(false);
    // Another shop's item has no price here: createSale refuses it on its own.
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    expect(await saleSetsPrices(db, other, { items: [line(tea, 1)] })).toBe(false);
  });
});
