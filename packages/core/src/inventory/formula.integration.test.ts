import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { listSalts, renameSalt } from "./formula";
import { readComposition } from "./formula-text";
import { searchItemIds } from "../search/full-text";

describe("medicine formula (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let ctx: { businessId: string; warehouseId: string };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Pharmacy", businessType: "pharmacy" }))!.id;
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Shop" }))!.id;
    ctx = { businessId, warehouseId };
  });

  const make = (name: string, composition?: { salt: string; strength?: string | null }[] | null) =>
    createItem(db, ctx, { name, salePrice: 100, openingStock: 0, composition });
  const row = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0]!;

  it("saves the formula as JSON and as words, and finds the item by it", async () => {
    const panadol = await make("Panadol Extra", [
      { salt: "Paracetamol", strength: "500mg" },
      { salt: "Caffeine", strength: "65mg" },
    ]);
    expect(panadol.formula).toBe("Paracetamol 500mg + Caffeine 65mg");
    expect(readComposition(panadol.composition)).toEqual([
      { salt: "Paracetamol", strength: "500mg" },
      { salt: "Caffeine", strength: "65mg" },
    ]);
    expect(await searchItemIds(db, businessId, "caffeine")).toEqual([panadol.id]);
  });

  it("uses the shop's spelling of a salt already in use", async () => {
    await make("Panadol", [{ salt: "Paracetamol", strength: "500mg" }]);
    const calpol = await make("Calpol", [{ salt: " paracetamol ", strength: "120 mg/5ml" }]);
    expect(calpol.formula).toBe("Paracetamol 120 mg/5ml");
  });

  it("a new salt typed all in small letters gets capitals; one typed with capitals stays as typed", async () => {
    const amox = await make("Amoxil", [
      { salt: "amoxicillin", strength: "500mg" },
      { salt: "clavulanic acid", strength: "125mg" },
    ]);
    expect(amox.formula).toBe("Amoxicillin 500mg + Clavulanic Acid 125mg");
    const met = await make("Glucophage", [{ salt: "Metformin HCl", strength: "500mg" }]);
    expect(met.formula).toBe("Metformin HCl 500mg");
  });

  it("an item's own spelling can still be changed when no other item uses the salt", async () => {
    const item = await make("Brufen", [{ salt: "ibuprofen", strength: "400mg" }]);
    const updated = await updateItem(db, { businessId }, item.id, {
      name: "Brufen",
      salePrice: 100,
      composition: [{ salt: "Ibuprofen", strength: "400mg" }],
    });
    expect(updated.formula).toBe("Ibuprofen 400mg");
  });

  it("left out keeps the formula; an empty list clears it", async () => {
    const item = await make("Panadol", [{ salt: "Paracetamol", strength: "500mg" }]);
    await updateItem(db, { businessId }, item.id, { name: "Panadol Tab", salePrice: 120 });
    expect((await row(item.id)).formula).toBe("Paracetamol 500mg");
    await updateItem(db, { businessId }, item.id, { name: "Panadol Tab", salePrice: 120, composition: [] });
    const cleared = await row(item.id);
    expect([cleared.formula, cleared.composition]).toEqual([null, null]);
  });

  it("lists the salts in use with how many items have each, A to Z", async () => {
    await make("Panadol", [{ salt: "Paracetamol", strength: "500mg" }]);
    await make("Panadol Extra", [
      { salt: "Paracetamol", strength: "500mg" },
      { salt: "Caffeine", strength: "65mg" },
    ]);
    await make("Sugar");
    expect(await listSalts(db, businessId)).toEqual([
      { name: "Caffeine", items: 1 },
      { name: "Paracetamol", items: 2 },
    ]);
  });

  it("renaming a salt changes every item's formula, and joins two spellings into one", async () => {
    const a = await make("Panadol", [{ salt: "Paracetamol", strength: "500mg" }]);
    const b = await make("Febrol", [{ salt: "Paracetmol", strength: "500mg" }]);
    const result = await renameSalt(db, businessId, { from: "paracetmol", to: "paracetamol" });
    expect(result.items).toBe(1);
    // Joined into the spelling already in use; searchable by it.
    expect((await row(b.id)).formula).toBe("Paracetamol 500mg");
    expect((await row(a.id)).formula).toBe("Paracetamol 500mg");
    expect(await listSalts(db, businessId)).toEqual([{ name: "Paracetamol", items: 2 }]);
    expect(new Set(await searchItemIds(db, businessId, "paracetamol"))).toEqual(new Set([a.id, b.id]));
  });

  it("refuses a rename that would put one salt twice on an item, and an unknown salt", async () => {
    await make("Odd", [
      { salt: "Paracetamol", strength: "500mg" },
      { salt: "Paracetmol", strength: "500mg" },
    ]);
    await expect(renameSalt(db, businessId, { from: "Paracetmol", to: "Paracetamol" })).rejects.toThrow(/Odd/);
    await expect(renameSalt(db, businessId, { from: "Nothing", to: "Else" })).rejects.toThrow(/no item/i);
  });

  it("never changes another shop's items", async () => {
    const otherBiz = (await insertRow(db, businesses, { name: "Other", businessType: "pharmacy" }))!.id;
    const theirs = await insertRow(db, items, {
      businessId: otherBiz,
      name: "Their Panadol",
      salePrice: 100,
      composition: JSON.stringify([{ salt: "Paracetmol", strength: "500mg" }]),
      formula: "Paracetmol 500mg",
    });
    await make("Febrol", [{ salt: "Paracetmol", strength: "500mg" }]);
    await renameSalt(db, businessId, { from: "Paracetmol", to: "Paracetamol" });
    expect((await row(theirs!.id)).formula).toBe("Paracetmol 500mg");
  });
});
