import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { categories, itemBranches, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { getBusinessContext, type AppContext } from "../onboarding/get-onboarding-status";
import { createDevice } from "../devices/create-device";
import { createBranch } from "../branches/branches";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { saleSetsPrices } from "../invoice/sale-discount";
import { adjustItemStock } from "./adjust-item-stock";
import { listItemsWithStock } from "./list-items-with-stock";
import { getItemBranches, setItemAllBranches, setItemBranch } from "./item-branches";

/** Items per branch (plans/research/branches.md, B2): each branch sells its own range at its own price. */
describe("items per branch (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let lahore: AppContext;
  let plate: string;
  let cup: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    lahore = (
      await completeOnboarding(db, {
        language: "en",
        businessName: "Crockery House",
        businessType: "general_store",
        owner: { name: "Nawais", pin: "1234" },
      })
    ).context;
    const item = (name: string, salePrice: number, categoryId?: string) =>
      insertRow(db, items, { businessId: biz(), name, salePrice, categoryId }).then((i) => i.id);
    plate = await item("Dinner plate", 50_000);
    cup = await item("Tea cup", 20_000);
    supplierId = (await insertRow(db, parties, { businessId: biz(), name: "Importer", type: "supplier" })).id;
  });

  const biz = () => lahore.business.id;
  /** Karachi with a till of its own; returns that till's context. */
  async function karachi(choice?: Parameters<typeof createBranch>[2]["items"]) {
    const branch = await createBranch(db, biz(), { name: "Karachi", items: choice });
    const till = await createDevice(db, { businessId: biz(), branchId: branch.id });
    return (await getBusinessContext(db, biz(), till.id))!;
  }
  const sellable = async (ctx: AppContext) =>
    Object.fromEntries(
      (await listItemsWithStock(db, { businessId: biz(), branchId: ctx.branchId })).map((i) => [
        i.name,
        [i.salePrice, i.currentStock],
      ]),
    );
  const sale = (ctx: AppContext, itemId: string, unitPrice: number) =>
    createSale(
      db,
      { businessId: biz(), branchId: ctx.branchId, warehouseId: ctx.warehouseId },
      {
        partyId: null,
        date: Date.now(),
        channel: "pos",
        items: [{ itemId, qty: 1, unitPrice }],
        payments: [{ accountId: ctx.cashAccountId, amount: unitPrice }],
      },
    );

  it("with one branch everything is sold at the item's own price", async () => {
    expect(await sellable(lahore)).toEqual({ "Dinner plate": [50_000, 0], "Tea cup": [20_000, 0] });
  });

  it("a branch price applies only at that branch; the item keeps its own price elsewhere", async () => {
    const k = await karachi();
    await setItemBranch(db, biz(), { itemId: plate, branchId: k.branchId, sold: true, salePrice: 550 });
    expect((await sellable(k))["Dinner plate"]).toEqual([55_000, 0]);
    expect((await sellable(lahore))["Dinner plate"]).toEqual([50_000, 0]);
    // The Items screen (no branch) shows the item's own price.
    expect((await listItemsWithStock(db, { businessId: biz() })).find((i) => i.id === plate)!.salePrice).toBe(50_000);

    // A discount is measured against the branch's price.
    const line = (unitPrice: number) => ({ items: [{ itemId: plate, qty: 1, unitPrice }] });
    expect(await saleSetsPrices(db, biz(), line(540), k.branchId)).toBe(true);
    expect(await saleSetsPrices(db, biz(), line(550), k.branchId)).toBe(false);
    expect(await saleSetsPrices(db, biz(), line(500), lahore.branchId)).toBe(false);

    // Back to the item's price.
    await setItemBranch(db, biz(), { itemId: plate, branchId: k.branchId, sold: true, salePrice: null });
    expect((await sellable(k))["Dinner plate"]).toEqual([50_000, 0]);
    expect(await db.select().from(itemBranches)).toHaveLength(1);
  });

  it("a branch that doesn't sell an item can't see or sell it; the last branch can't be switched off", async () => {
    const k = await karachi();
    await setItemBranch(db, biz(), { itemId: cup, branchId: k.branchId, sold: false });
    expect(Object.keys(await sellable(k))).toEqual(["Dinner plate"]);
    await expect(sale(k, cup, 200)).rejects.toThrow(
      "Tea cup isn't sold at Karachi. Switch it on for Karachi on the item's page first.",
    );
    expect((await sale(lahore, cup, 200)).total).toBe(20_000);
    await expect(setItemBranch(db, biz(), { itemId: cup, branchId: lahore.branchId, sold: false })).rejects.toThrow(
      "Main Branch is the only branch selling this item. Keep it on, or switch it on at another branch first.",
    );
    expect((await getItemBranches(db, biz(), cup))!.branches.map((b) => [b.name, b.sold])).toEqual([
      ["Main Branch", true],
      ["Karachi", false],
    ]);
  });

  it("each branch's list counts only its own stock", async () => {
    const k = await karachi();
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId: plate, warehouseId: lahore.warehouseId, direction: "in", qty: 10, reason: "found", date: Date.now() },
    );
    expect((await sellable(lahore))["Dinner plate"]).toEqual([50_000, 10]);
    expect((await sellable(k))["Dinner plate"]).toEqual([50_000, 0]);
    expect((await listItemsWithStock(db, { businessId: biz() })).find((i) => i.id === plate)!.currentStock).toBe(10);
  });

  it("stock arriving at a branch puts the item on sale there: a purchase or stock added", async () => {
    const k = await karachi({ mode: "none" });
    expect(await sellable(k)).toEqual({});
    await createPurchase(
      db,
      { businessId: biz(), branchId: k.branchId, warehouseId: k.warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId: plate, qty: 4, unitCost: 300 }] },
    );
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId: cup, warehouseId: k.warehouseId, direction: "in", qty: 2, reason: "found", date: Date.now() },
    );
    expect(await sellable(k)).toEqual({ "Dinner plate": [50_000, 4], "Tea cup": [20_000, 2] });
    // Stock going out doesn't change what's sold.
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId: cup, warehouseId: k.warehouseId, direction: "out", qty: 2, reason: "damaged", date: Date.now() },
    );
    expect(Object.keys(await sellable(k))).toEqual(["Dinner plate", "Tea cup"]);
  });

  it("a new branch sells all items, none for now, or chosen categories (sub-categories included)", async () => {
    const kitchen = await insertRow(db, categories, { businessId: biz(), name: "Kitchen" });
    const pots = await insertRow(db, categories, { businessId: biz(), name: "Pots", parentId: kitchen.id });
    const pot = (await insertRow(db, items, { businessId: biz(), name: "Cooking pot", salePrice: 90_000, categoryId: pots.id }))
      .id;
    await db.update(items).set({ categoryId: kitchen.id }).where(eq(items.id, cup));

    const k = await karachi({ mode: "categories", categoryIds: [kitchen.id] });
    expect(Object.keys(await sellable(k))).toEqual(["Cooking pot", "Tea cup"]);
    // Lahore is untouched.
    expect(Object.keys(await sellable(lahore))).toEqual(["Cooking pot", "Dinner plate", "Tea cup"]);
    expect(pot).toBeTruthy();

    // An item kept to Lahore only, then a third branch that sells "all items": it gets that one too.
    await setItemAllBranches(db, biz(), { itemId: plate, allBranches: false });
    const isl = await createBranch(db, biz(), { name: "Islamabad" });
    const islTill = await createDevice(db, { businessId: biz(), branchId: isl.id });
    expect(Object.keys(await sellable((await getBusinessContext(db, biz(), islTill.id))!))).toEqual([
      "Cooking pot",
      "Dinner plate",
      "Tea cup",
    ]);
  });

  it("'new branches sell it' off: today's branches keep selling it, a new one doesn't", async () => {
    const k = await karachi();
    await setItemAllBranches(db, biz(), { itemId: cup, allBranches: false });
    expect(Object.keys(await sellable(k))).toContain("Tea cup");
    expect(Object.keys(await sellable(lahore))).toContain("Tea cup");
    const isl = await createBranch(db, biz(), { name: "Islamabad", items: { mode: "categories", categoryIds: ["none"] } });
    expect((await getItemBranches(db, biz(), cup))!.branches.find((b) => b.branchId === isl.id)!.sold).toBe(false);
    // Rows are one per item and branch, whatever writes them.
    await setItemBranch(db, biz(), { itemId: cup, branchId: k.branchId, sold: true, salePrice: 210 });
    expect((await db.select().from(itemBranches).where(eq(itemBranches.itemId, cup))).length).toBe(2);
  });
});
