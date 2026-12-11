import { describe, it, expect, beforeEach } from "vitest";
import { businesses, users, categories, units, warehouses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { completeOnboarding } from "./complete-onboarding";
import { getOnboardingStatus } from "./get-onboarding-status";
import { BUSINESS_PRESETS } from "./business-presets";
import { verifyUserPin } from "../users/verify-user-pin";
import { updateBusinessProfile, setBusinessImage, getBusinessImage } from "../settings/update-business-profile";

const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const base = {
  language: "en" as const,
  businessName: "  Al-Karam Medical  ",
  businessType: "pharmacy" as const,
  owner: { name: "Nawais", pin: "1234" },
};

describe("completeOnboarding (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it("creates the shop, its first branch/warehouse/cash account, presets and the owner in one go", async () => {
    const { context, owner } = await completeOnboarding(db, { ...base, phone: " 0300-1234567 ", address: "", ntn: "1234567-8" });
    expect(context.business).toMatchObject({
      name: "Al-Karam Medical",
      businessType: "pharmacy",
      phone: "0300-1234567",
      address: null,
      ntn: "1234567-8",
      hasLogo: false,
    });
    expect(context.business).not.toHaveProperty("logo");
    expect(await db.select().from(warehouses)).toHaveLength(1);
    expect(await db.select().from(accounts)).toHaveLength(1);
    expect((await db.select().from(categories)).map((c) => c.name).sort()).toEqual([...BUSINESS_PRESETS.pharmacy.categories].sort());
    expect((await db.select().from(units)).map((u) => u.name).sort()).toEqual([...BUSINESS_PRESETS.pharmacy.units].sort());
    expect(owner).toMatchObject({ name: "Nawais", role: "owner" });
    expect(owner).not.toHaveProperty("pinHash");
    expect(await verifyUserPin(db, { userId: owner.id, pin: "1234" })).toMatchObject({ id: owner.id });
    expect(await getOnboardingStatus(db)).toEqual(context);
  });

  it("stores a valid logo and reports hasLogo, without sending the bytes in the context", async () => {
    const { context } = await completeOnboarding(db, { ...base, logo: PNG_1x1 });
    expect(context.business.hasLogo).toBe(true);
    expect(await getBusinessImage(db, context.business.id, "logo")).toBe(PNG_1x1);
  });

  it("writes nothing at all when any part is invalid", async () => {
    await expect(completeOnboarding(db, { ...base, logo: Buffer.from("not an image").toString("base64") })).rejects.toThrow("Only JPG or PNG");
    await expect(completeOnboarding(db, { ...base, owner: { name: "N", pin: "12" } })).rejects.toThrow();
    await expect(completeOnboarding(db, { ...base, ntn: "12;DROP" })).rejects.toThrow("NTN");
    await expect(completeOnboarding(db, { ...base, businessType: "retail" as never })).rejects.toThrow(); // old types aren't offered
    for (const table of [businesses, users, categories, units, warehouses, accounts]) {
      expect(await db.select().from(table)).toHaveLength(0);
    }
  });

  it("a shop type with no categories still gets its units", async () => {
    await completeOnboarding(db, { ...base, businessType: "other" });
    expect(await db.select().from(categories)).toHaveLength(0);
    expect((await db.select().from(units)).map((u) => u.name)).toEqual(["Piece"]);
  });

  it("Settings can edit the details and replace or remove the logo", async () => {
    const { context } = await completeOnboarding(db, base);
    const id = context.business.id;
    const updated = await updateBusinessProfile(db, id, {
      name: "Al-Karam",
      language: "ur",
      currency: "PKR",
      printerPreference: "thermal",
      phone: "042-111",
      address: " Main Bazar ",
      ntn: "",
      defaultCreditDays: 15,
    });
    expect(updated).toMatchObject({ name: "Al-Karam", phone: "042-111", address: "Main Bazar", ntn: null, defaultCreditDays: 15 });
    // The financial year starts in July unless the owner changes it; leaving it out keeps it.
    expect(updated.financialYearStartMonth).toBe(7);
    const january = await updateBusinessProfile(db, id, {
      name: "Al-Karam",
      language: "ur",
      currency: "PKR",
      printerPreference: "thermal",
      defaultCreditDays: 15,
      financialYearStartMonth: 1,
    });
    expect(january.financialYearStartMonth).toBe(1);
    await expect(
      updateBusinessProfile(db, id, {
        name: "Al-Karam",
        language: "ur",
        currency: "PKR",
        printerPreference: "thermal",
        defaultCreditDays: 15,
        financialYearStartMonth: 13,
      }),
    ).rejects.toThrow();
    expect((await setBusinessImage(db, id, "logo", PNG_1x1)).hasLogo).toBe(true);
    expect((await setBusinessImage(db, id, "logo", null)).hasLogo).toBe(false);
    expect(await getBusinessImage(db, id, "logo")).toBeNull();
    await expect(setBusinessImage(db, id, "logo", "AAAA")).rejects.toThrow("Only JPG or PNG");
  });

  it("keeps how customers pay: the details text and the QR picture, apart from the logo", async () => {
    const { context } = await completeOnboarding(db, base);
    const id = context.business.id;
    const profile = { name: "Shop", language: "en" as const, currency: "PKR", printerPreference: "a4" as const, defaultCreditDays: 30 };
    expect(await updateBusinessProfile(db, id, { ...profile, paymentDetails: " Raast ID 0300-1234567 " })).toMatchObject({
      paymentDetails: "Raast ID 0300-1234567",
    });
    const withQr = await setBusinessImage(db, id, "paymentQr", PNG_1x1);
    expect(withQr).toMatchObject({ hasPaymentQr: true, hasLogo: false });
    // The picture is fetched on its own, never carried in the profile.
    expect(withQr).not.toHaveProperty("paymentQr");
    expect(await getBusinessImage(db, id, "paymentQr")).toBe(PNG_1x1);
    expect(await getBusinessImage(db, id, "logo")).toBeNull();
    expect(await updateBusinessProfile(db, id, { ...profile, paymentDetails: "" })).toMatchObject({ paymentDetails: null, hasPaymentQr: true });
    await expect(updateBusinessProfile(db, id, { ...profile, paymentDetails: "x".repeat(256) })).rejects.toThrow("under 255 characters");
  });
});
