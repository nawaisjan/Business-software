import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { updateItem } from "../inventory/update-item";
import { importItems } from "../import/import-items";
import { archiveTaxType, listTaxTypes, restoreTaxType, saveTaxType, updateTaxSettings } from "./tax-types";

describe("sales tax settings and tax types (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  const turnOn = (extra: { pricesIncludeTax?: boolean; strn?: string } = {}) =>
    updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: true, ...extra });
  const list = () => listTaxTypes(db, { businessId });
  const byName = async (name: string) => (await list()).find((t) => t.name === name)!;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
  });

  it("is off for a new shop, with no tax types", async () => {
    const [shop] = await db.select().from(businesses);
    expect(shop).toMatchObject({ salesTaxEnabled: false, pricesIncludeTax: true, strn: null });
    expect(await list()).toEqual([]);
  });

  it("turning it on adds the starter types once, Standard 18% the default; STRN saved, blank clears it", async () => {
    const profile = await turnOn({ strn: " 32-77-8761-758-52 " });
    expect(profile).toMatchObject({ salesTaxEnabled: true, pricesIncludeTax: true, strn: "32-77-8761-758-52" });
    const types = (await list()).map((t) => [t.name, t.rate, t.kind, t.isDefault]);
    expect(types).toEqual([
      ["Standard", 1800, "charged", true],
      ["Reduced", 1000, "charged", false],
      ["Already in printed price", 1800, "paid_before", false],
      ["Medicines", 100, "paid_before", false],
      ["Exempt", 0, "exempt", false],
    ]);

    // Off and on again: settings change, nothing doubles, the owner's edits stay.
    await saveTaxType(
      db,
      { businessId },
      { id: (await byName("Reduced")).id, name: "Stationery", ratePercent: 10, kind: "charged" },
    );
    expect(await updateTaxSettings(db, businessId, { salesTaxEnabled: false, pricesIncludeTax: false, strn: "" })).toMatchObject({
      salesTaxEnabled: false,
      pricesIncludeTax: false,
      strn: null,
    });
    await turnOn();
    expect((await list()).map((t) => t.name)).toEqual([
      "Standard",
      "Stationery",
      "Already in printed price",
      "Medicines",
      "Exempt",
    ]);
  });

  it("two tills turning it on offline make the same rows (same ids), so sync merges them", async () => {
    await turnOn();
    const other = await createTestDb();
    await insertRow(other, businesses, { id: businessId, name: "Shop", businessType: "general_store" });
    await updateTaxSettings(other, businessId, { salesTaxEnabled: true, pricesIncludeTax: true });
    const ids = (await list()).map((t) => t.id);
    expect((await listTaxTypes(other, { businessId })).map((t) => t.id)).toEqual(ids);
    expect(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    // Another shop gets its own ids.
    const shop2 = (await insertRow(db, businesses, { name: "Shop 2", businessType: "general_store" })).id;
    await updateTaxSettings(db, shop2, { salesTaxEnabled: true, pricesIncludeTax: true });
    expect((await listTaxTypes(db, { businessId: shop2 })).some((t) => ids.includes(t.id))).toBe(false);
  });

  it("rejects a STRN with symbols", async () => {
    await expect(turnOn({ strn: "12/34" })).rejects.toThrow("STRN can only contain");
  });

  it("adds and edits types; the rate is kept in hundredths of a percent", async () => {
    await expect(saveTaxType(db, { businessId }, { name: "Special", ratePercent: 5, kind: "charged" })).rejects.toThrow(
      "Turn on sales tax",
    );
    await turnOn();
    const added = await saveTaxType(db, { businessId }, { name: "Special", ratePercent: 2.5, kind: "charged" });
    expect(added).toMatchObject({ name: "Special", rate: 250, kind: "charged", isDefault: false });
    const edited = await saveTaxType(db, { businessId }, { id: added.id, name: "Special", ratePercent: 0.25, kind: "charged" });
    expect(edited.rate).toBe(25);

    await expect(saveTaxType(db, { businessId }, { name: "X", ratePercent: 101, kind: "charged" })).rejects.toThrow(
      "more than 100%",
    );
    await expect(saveTaxType(db, { businessId }, { name: "X", ratePercent: 1.234, kind: "charged" })).rejects.toThrow(
      "two decimals",
    );
    await expect(saveTaxType(db, { businessId }, { name: "X", ratePercent: 5, kind: "exempt" })).rejects.toThrow(
      "Exempt items have no tax rate",
    );
    await expect(saveTaxType(db, { businessId }, { name: " ", ratePercent: 5, kind: "charged" })).rejects.toThrow(
      "Give the tax type a name",
    );
  });

  it("keeps exactly one default; the default can't be switched off directly", async () => {
    await turnOn();
    const standard = await byName("Standard");
    await expect(
      saveTaxType(db, { businessId }, { id: standard.id, name: "Standard", ratePercent: 18, kind: "charged", isDefault: false }),
    ).rejects.toThrow("Choose another default");
    const reduced = await byName("Reduced");
    await saveTaxType(db, { businessId }, { id: reduced.id, name: "Reduced", ratePercent: 10, kind: "charged", isDefault: true });
    const defaults = (await list()).filter((t) => t.isDefault);
    expect(defaults.map((t) => t.name)).toEqual(["Reduced"]);
    expect((await list())[0]!.name).toBe("Reduced"); // the default lists first
  });

  it("archives an unused type; refuses the default, a type items use, and another shop's type", async () => {
    await turnOn();
    await expect(archiveTaxType(db, { businessId }, (await byName("Standard")).id)).rejects.toThrow("default tax type");

    const reduced = await byName("Reduced");
    await createItem(
      db,
      { businessId, warehouseId },
      { name: "Notebook", salePrice: 100, openingStock: 0, taxTypeId: reduced.id },
    );
    await expect(archiveTaxType(db, { businessId }, reduced.id)).rejects.toThrow("1 item uses this tax type");

    const exempt = await byName("Exempt");
    await archiveTaxType(db, { businessId }, exempt.id);
    expect((await list()).map((t) => t.name)).not.toContain("Exempt");
    await expect(archiveTaxType(db, { businessId }, exempt.id)).rejects.toThrow("Tax type not found");
    await expect(
      saveTaxType(db, { businessId }, { id: exempt.id, name: "Exempt", ratePercent: 0, kind: "exempt" }),
    ).rejects.toThrow("Tax type not found");

    const shop2 = (await insertRow(db, businesses, { name: "Shop 2", businessType: "general_store" })).id;
    await expect(archiveTaxType(db, { businessId: shop2 }, reduced.id)).rejects.toThrow("Tax type not found");
  });

  it("restores an archived type: back in the choices; refuses one in use and another shop's", async () => {
    await turnOn();
    const exempt = await byName("Exempt");
    await expect(restoreTaxType(db, { businessId }, exempt.id)).rejects.toThrow("already in use");
    await archiveTaxType(db, { businessId }, exempt.id);
    expect((await listTaxTypes(db, { businessId }, { archived: true })).map((t) => t.name)).toEqual(["Exempt"]);

    const shop2 = (await insertRow(db, businesses, { name: "Shop 2", businessType: "general_store" })).id;
    await expect(restoreTaxType(db, { businessId: shop2 }, exempt.id)).rejects.toThrow("Tax type not found");

    await restoreTaxType(db, { businessId }, exempt.id);
    expect((await list()).map((t) => t.name)).toContain("Exempt");
    expect(await listTaxTypes(db, { businessId }, { archived: true })).toEqual([]);
    // Usable again: an item can take it.
    await createItem(db, { businessId, warehouseId }, { name: "Bread", salePrice: 50, openingStock: 0, taxTypeId: exempt.id });
  });

  it("items take a tax type of their own shop, in use; empty means the shop's default", async () => {
    await turnOn();
    const medicines = await byName("Medicines");
    const item = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Panadol", salePrice: 35, openingStock: 0, taxTypeId: medicines.id },
    );
    expect(item.taxTypeId).toBe(medicines.id);
    expect(
      (await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 90, openingStock: 0 })).taxTypeId,
    ).toBeNull();

    // Editing other fields keeps the tax type; null goes back to the default.
    expect((await updateItem(db, { businessId }, item.id, { name: "Panadol 500mg", salePrice: 35 })).taxTypeId).toBe(
      medicines.id,
    );
    expect(
      (await updateItem(db, { businessId }, item.id, { name: "Panadol 500mg", salePrice: 35, taxTypeId: null })).taxTypeId,
    ).toBeNull();

    const shop2 = (await insertRow(db, businesses, { name: "Shop 2", businessType: "general_store" })).id;
    await updateTaxSettings(db, shop2, { salesTaxEnabled: true, pricesIncludeTax: true });
    const theirs = (await listTaxTypes(db, { businessId: shop2 }))[0]!.id;
    await expect(updateItem(db, { businessId }, item.id, { name: "Panadol", salePrice: 35, taxTypeId: theirs })).rejects.toThrow(
      "Tax type not found",
    );
    await expect(
      createItem(db, { businessId, warehouseId }, { name: "X", salePrice: 1, openingStock: 0, taxTypeId: theirs }),
    ).rejects.toThrow("Tax type not found");
    expect((await db.select().from(items)).map((i) => i.name).sort()).toEqual(["Panadol 500mg", "Soap"]);
  });

  it("import matches the Tax type column by name; unknown names are reported", async () => {
    const before = await importItems(
      db,
      { businessId, warehouseId },
      [{ name: "Pen", salePrice: 20, taxType: "Standard" }],
      "skip",
    );
    expect(before.errors).toEqual([{ row: 1, message: "Turn on sales tax in Settings before importing tax types" }]);

    await turnOn();
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Pen", salePrice: 20, taxType: "  reduced " },
        { name: "Eggs", salePrice: 30, taxType: "Zero" },
        { name: "Bread", salePrice: 150 },
      ],
      "update",
    );
    expect(result.created).toBe(2);
    expect(result.errors[0]).toEqual({
      row: 2,
      message: 'Unknown tax type "Zero". Use one of: Standard, Reduced, Already in printed price, Medicines, Exempt',
    });
    const reduced = await byName("Reduced");
    const rows = await db.select().from(items);
    expect(rows.find((i) => i.name === "Pen")!.taxTypeId).toBe(reduced.id);
    expect(rows.find((i) => i.name === "Bread")!.taxTypeId).toBeNull();

    // Updating a duplicate: a given tax type changes, a blank cell keeps it.
    const exempt = await byName("Exempt");
    await importItems(db, { businessId, warehouseId }, [{ name: "Pen", salePrice: 25, taxType: "Exempt" }], "update");
    await importItems(db, { businessId, warehouseId }, [{ name: "Pen", salePrice: 26 }], "update");
    expect((await db.select().from(items)).find((i) => i.name === "Pen")!.taxTypeId).toBe(exempt.id);
  });

  it("import also reads another app's tax column: a name with its rate, or a rate only one charged type has", async () => {
    await turnOn();
    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "A", salePrice: 1, taxType: "Reduced (10%)" },
        { name: "B", salePrice: 1, taxType: "GST@18%" },
        { name: "C", salePrice: 1, taxType: 10 },
        { name: "D", salePrice: 1, taxType: "1%" }, // only a paid-before type has 1%: not a guess we make
      ],
      "skip",
    );
    expect(result.created).toBe(3);
    expect(result.errors.map((e) => e.row)).toEqual([4]);
    const rows = await db.select().from(items);
    const typeOf = (name: string) => rows.find((i) => i.name === name)!.taxTypeId;
    expect(typeOf("A")).toBe((await byName("Reduced")).id);
    expect(typeOf("B")).toBe((await byName("Standard")).id); // printed-price 18% is not "charged"
    expect(typeOf("C")).toBe((await byName("Reduced")).id);

    // Two charged types at the same rate: a bare rate is ambiguous, so it's reported.
    await saveTaxType(db, { businessId }, { name: "Stationery", ratePercent: 10, kind: "charged" });
    const again = await importItems(db, { businessId, warehouseId }, [{ name: "E", salePrice: 1, taxType: "10%" }], "skip");
    expect(again.errors).toHaveLength(1);
  });
});
