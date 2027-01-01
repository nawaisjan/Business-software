import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { getBusinessContext, type AppContext } from "../onboarding/get-onboarding-status";
import { createDevice } from "../devices/create-device";
import { createBranch } from "../branches/branches";
import { customItemId, ensureCustomItem } from "./custom-item";
import { listItemsWithStock } from "./list-items-with-stock";
import { setItemBranch } from "./item-branches";
import { changeRates } from "./change-rates";

/** Today's rates (plans/research/kiryana.md K1): many prices saved at once, for the branch's own price. */
describe("today's rates (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let shop: AppContext;
  let sugar: string;
  let atta: string;

  beforeEach(async () => {
    db = await createTestDb();
    shop = (
      await completeOnboarding(db, {
        language: "en",
        businessName: "Madina Kiryana",
        businessType: "general_store",
        owner: { name: "Aslam", pin: "1234" },
      })
    ).context;
    const item = (name: string, salePrice: number) =>
      insertRow(db, items, { businessId: biz(), name, salePrice }).then((i) => i.id);
    sugar = await item("Sugar", 28_000);
    atta = await item("Atta", 12_000);
  });

  const biz = () => shop.business.id;
  const at = (ctx: AppContext) => ({ businessId: ctx.business.id, branchId: ctx.branchId });
  const prices = async (ctx: AppContext = shop) =>
    Object.fromEntries(
      (await listItemsWithStock(db, { businessId: biz(), branchId: ctx.branchId })).map((i) => [i.name, i.salePrice]),
    );

  it("saves many prices at once and says what changed", async () => {
    const result = await changeRates(db, at(shop), {
      changes: [
        { itemId: sugar, salePrice: 290, expected: 280 },
        { itemId: atta, salePrice: 120, expected: 120 }, // unchanged: left out
      ],
    });
    expect(result.changed).toEqual([{ itemId: sugar, name: "Sugar", oldPrice: 28_000, newPrice: 29_000, branchPrice: false }]);
    expect(result.skipped).toEqual([]);
    expect(await prices()).toMatchObject({ Sugar: 29_000, Atta: 12_000 });
  });

  it("an undo leaves a price that changed again since", async () => {
    await changeRates(db, at(shop), {
      changes: [
        { itemId: sugar, salePrice: 290 },
        { itemId: atta, salePrice: 125 },
      ],
    });
    await changeRates(db, at(shop), { changes: [{ itemId: atta, salePrice: 130 }] }); // someone else, later
    const undo = await changeRates(db, at(shop), {
      undo: true,
      changes: [
        { itemId: sugar, salePrice: 280, expected: 290 },
        { itemId: atta, salePrice: 120, expected: 125 },
      ],
    });
    expect(undo.changed.map((c) => c.name)).toEqual(["Sugar"]);
    expect(undo.skipped).toEqual([{ itemId: atta, name: "Atta" }]);
    expect(await prices()).toMatchObject({ Sugar: 28_000, Atta: 13_000 });
  });

  it("changes a branch's own price there, and the item's price elsewhere", async () => {
    const branch = await createBranch(db, biz(), { name: "Saddar" });
    const saddar = (await getBusinessContext(
      db,
      biz(),
      (await createDevice(db, { businessId: biz(), branchId: branch.id })).id,
    ))!;
    await setItemBranch(db, biz(), { itemId: sugar, branchId: branch.id, sold: true, salePrice: 300 });

    const there = await changeRates(db, at(saddar), {
      changes: [
        { itemId: sugar, salePrice: 310 },
        { itemId: atta, salePrice: 125 },
      ],
    });
    expect(there.changed.map((c) => [c.name, c.branchPrice])).toEqual([
      ["Sugar", true],
      ["Atta", false],
    ]);
    expect(await prices(saddar)).toMatchObject({ Sugar: 31_000, Atta: 12_500 });
    expect(await prices()).toMatchObject({ Sugar: 28_000, Atta: 12_500 }); // the item's own price stays for sugar
  });

  it("refuses bad lists", async () => {
    await expect(changeRates(db, at(shop), { changes: [] })).rejects.toThrow("Change at least one price");
    await expect(changeRates(db, at(shop), { changes: [{ itemId: sugar, salePrice: -1 }] })).rejects.toThrow("can't be negative");
    await expect(
      changeRates(db, at(shop), {
        changes: [
          { itemId: sugar, salePrice: 1 },
          { itemId: sugar, salePrice: 2 },
        ],
      }),
    ).rejects.toThrow("listed twice");
    await ensureCustomItem(db, biz());
    await expect(changeRates(db, at(shop), { changes: [{ itemId: customItemId(biz()), salePrice: 1 }] })).rejects.toThrow(
      "no longer exists",
    );
    await db.update(items).set({ deletedAt: Date.now() }).where(eq(items.id, atta));
    await expect(changeRates(db, at(shop), { changes: [{ itemId: atta, salePrice: 1 }] })).rejects.toThrow("no longer exists");
  });

  it("only touches its own shop's items", async () => {
    const other = (
      await completeOnboarding(db, {
        language: "en",
        businessName: "Other",
        businessType: "general_store",
        owner: { name: "B", pin: "5678" },
      })
    ).context;
    await expect(changeRates(db, at(other), { changes: [{ itemId: sugar, salePrice: 1 }] })).rejects.toThrow("no longer exists");
    expect(await prices()).toMatchObject({ Sugar: 28_000 });
  });
});
