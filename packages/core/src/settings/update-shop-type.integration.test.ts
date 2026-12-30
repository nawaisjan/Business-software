import { describe, it, expect, beforeEach } from "vitest";
import { ONBOARDING_BUSINESS_TYPES } from "@business-suite/types";
import { categories, units } from "@business-suite/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "../test-utils/create-test-db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { BUSINESS_PRESETS, SHOP_FEATURES } from "../onboarding/business-presets";
import { updateShopType } from "./update-shop-type";
import { updateStockSettings } from "./update-business-profile";

const signUp = (
  db: Awaited<ReturnType<typeof createTestDb>>,
  businessType: (typeof ONBOARDING_BUSINESS_TYPES)[number],
  businessTypeOther?: string,
) =>
  completeOnboarding(db, {
    language: "en",
    businessName: "Shop",
    businessType,
    businessTypeOther,
    owner: { name: "Owner", pin: "1234" },
  });

describe("shop types (plans/research/shop-types.md)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it("every type offered at sign-up has a preset with units and known feature names", () => {
    for (const type of ONBOARDING_BUSINESS_TYPES) {
      const preset = BUSINESS_PRESETS[type];
      expect(preset.units.length, type).toBeGreaterThan(0);
      expect(preset.sampleLines.length, type).toBeGreaterThan(0);
      for (const f of preset.features) expect(SHOP_FEATURES).toContain(f);
      expect(new Set(preset.categories.map((c) => c.toLowerCase())).size, type).toBe(preset.categories.length);
    }
  });

  it("sign-up only suggests switches: none is on (an older till may still join the shop)", async () => {
    expect(BUSINESS_PRESETS.pharmacy.features).toContain("trackBatches");
    expect((await signUp(db, "pharmacy")).context.business.trackBatches).toBe(false);
  });

  it('keeps the "Other shop" answer only for type other', async () => {
    expect((await signUp(db, "other", "  Solar panels ")).context.business.businessTypeOther).toBe("Solar panels");
    const second = await createTestDb();
    expect((await signUp(second, "hardware", "ignored")).context.business.businessTypeOther).toBeNull();
  });

  it("changing the type changes no switch and no list unless asked", async () => {
    const { context } = await signUp(db, "pharmacy");
    await updateStockSettings(db, context.business.id, { trackBatches: true });
    const before = { cats: await db.select().from(categories), units: await db.select().from(units) };
    const { business, added } = await updateShopType(db, context.business.id, {
      businessType: "mobile_shop",
      addUsualLists: false,
    });
    expect(business.businessType).toBe("mobile_shop");
    expect(business.trackBatches).toBe(true);
    expect(added).toEqual({ categories: [], units: [] });
    expect(await db.select().from(categories)).toEqual(before.cats);
    expect(await db.select().from(units)).toEqual(before.units);
  });

  it("adds only the usual names the shop doesn't have (any case or spacing; archived ones count)", async () => {
    const { context } = await signUp(db, "general_store");
    const businessId = context.business.id;
    await db.insert(categories).values([
      { businessId, name: "  mobile   PHONES " },
      { businessId, name: "Repairs", archivedAt: Date.now() },
    ]);
    const { added } = await updateShopType(db, businessId, { businessType: "mobile_shop", addUsualLists: true });
    expect(added.categories).toEqual(["Used phones", "Chargers & cables", "Handsfree & audio", "Covers & protectors"]);
    expect(added.units).toEqual(["Box"]);
    const again = await updateShopType(db, businessId, { businessType: "mobile_shop", addUsualLists: true });
    expect(again.added).toEqual({ categories: [], units: [] });
    expect(await db.select().from(units).where(eq(units.name, "Piece"))).toHaveLength(1);
  });

  it("the Other answer is cleared when the type moves away from other", async () => {
    const { context } = await signUp(db, "other", "Solar");
    const { business } = await updateShopType(db, context.business.id, {
      businessType: "hardware",
      businessTypeOther: "x",
      addUsualLists: false,
    });
    expect(business.businessTypeOther).toBeNull();
  });

  it("changing to a type that suggests a switch doesn't turn it on, and an on switch stays on", async () => {
    const { context } = await signUp(db, "general_store");
    expect(
      (await updateShopType(db, context.business.id, { businessType: "pharmacy", addUsualLists: true })).business.trackBatches,
    ).toBe(false);
    await updateStockSettings(db, context.business.id, { trackBatches: true });
    expect(
      (await updateShopType(db, context.business.id, { businessType: "hardware", addUsualLists: false })).business.trackBatches,
    ).toBe(true);
  });
});
