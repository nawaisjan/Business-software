import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items, taxTypes, units, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { updateItem } from "../inventory/update-item";
import { bulkUpdateItems } from "../inventory/bulk-update-items";
import { importItems } from "../import/import-items";
import { createParty } from "../ledger/create-party";
import { saveTaxType, updateTaxSettings } from "../tax/tax-types";
import { saveItemListEntry } from "../item-lists/item-lists";
import { getFbrReadiness } from "./readiness";

describe("FBR details and readiness (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  const item = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0]!;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Wholesale", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
  });

  it("an item's HS code is saved on add, changed or cleared on edit, and kept when an edit leaves it out", async () => {
    const soap = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Soap", salePrice: 100, openingStock: 0, hsnCode: "34011100" },
    );
    expect((await item(soap.id)).hsnCode).toBe("3401.1100");
    await updateItem(db, { businessId }, soap.id, { name: "Soap", salePrice: 120 });
    expect((await item(soap.id)).hsnCode).toBe("3401.1100");
    await updateItem(db, { businessId }, soap.id, { name: "Soap", salePrice: 120, hsnCode: "3402.2000" });
    expect((await item(soap.id)).hsnCode).toBe("3402.2000");
    await updateItem(db, { businessId }, soap.id, { name: "Soap", salePrice: 120, hsnCode: "" });
    expect((await item(soap.id)).hsnCode).toBeNull();
    await expect(updateItem(db, { businessId }, soap.id, { name: "Soap", salePrice: 120, hsnCode: "soap" })).rejects.toThrow(
      "3401.1100",
    );
  });

  it("bulk edit and import fill HS codes (Excel's numbers too); blank import cells keep them", async () => {
    const soap = await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 100, openingStock: 0 });
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: soap.id, hsnCode: "3401.1100" }]);
    expect((await item(soap.id)).hsnCode).toBe("3401.1100");
    await expect(bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId: soap.id, hsnCode: "12" }])).rejects.toThrow();

    const result = await importItems(
      db,
      { businessId, warehouseId },
      [
        { name: "Soap", salePrice: 100 },
        { name: "Tea", salePrice: 500, hsCode: 902.3 },
        { name: "Shampoo", salePrice: 300, hsCode: 3305.1 },
      ],
      "update",
    );
    // 902.3 can't be an 8-digit code: that row is refused, the others go in.
    expect(result.errors).toEqual([{ row: 2, message: "Enter the HS code like 3401.1100." }]);
    expect((await item(soap.id)).hsnCode).toBe("3401.1100");
    const [shampoo] = await db.select().from(items).where(eq(items.name, "Shampoo"));
    expect(shampoo!.hsnCode).toBe("3305.1000");
  });

  it("tax types and units keep FBR's details; an edit that leaves them out keeps them", async () => {
    const type = await saveTaxType(
      db,
      { businessId },
      {
        name: "Reduced",
        ratePercent: 1,
        kind: "charged",
        fbrSaleType: "Goods at Reduced Rate",
        fbrSroScheduleNo: "EIGHTH SCHEDULE Table 1",
        fbrSroItemSerialNo: "82",
      },
    );
    await saveTaxType(db, { businessId }, { id: type.id, name: "Reduced 1%", ratePercent: 1, kind: "charged" });
    expect((await db.select().from(taxTypes).where(eq(taxTypes.id, type.id)))[0]).toMatchObject({
      name: "Reduced 1%",
      fbrSaleType: "Goods at Reduced Rate",
      fbrSroItemSerialNo: "82",
    });
    await saveTaxType(db, { businessId }, { id: type.id, name: "Reduced 1%", ratePercent: 1, kind: "charged", fbrSaleType: "" });
    expect((await db.select().from(taxTypes).where(eq(taxTypes.id, type.id)))[0]!.fbrSaleType).toBeNull();

    const kg = await saveItemListEntry(db, businessId, { kind: "units", name: "kg", fbrUom: "KG" });
    await saveItemListEntry(db, businessId, { kind: "units", id: kg.id, name: "Kg" });
    expect((await db.select().from(units).where(eq(units.id, kg.id)))[0]).toMatchObject({ name: "Kg", fbrUom: "KG" });
  });

  it("counts what FBR would refuse: items without HS codes, STRN customers without an NTN, tax types missing SRO details", async () => {
    await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 100, openingStock: 0, hsnCode: "3401.1100" });
    await createItem(db, { businessId, warehouseId }, { name: "Tea", salePrice: 100, openingStock: 0 });
    await createParty(
      db,
      { businessId },
      { name: "Registered, no NTN", type: "customer", strn: "3277876123456", openingBalance: 0 },
    );
    await createParty(
      db,
      { businessId },
      { name: "Registered", type: "customer", strn: "3277876123456", taxId: "1234567-8", openingBalance: 0 },
    );
    await createParty(db, { businessId }, { name: "Walk-in style", type: "customer", openingBalance: 0 });
    await createParty(db, { businessId }, { name: "A supplier", type: "supplier", strn: "3277876123456", openingBalance: 0 });
    await saveTaxType(db, { businessId }, { name: "Lower 1%", ratePercent: 1, kind: "charged" });
    await saveTaxType(
      db,
      { businessId },
      { name: "Zero with SRO", ratePercent: 0, kind: "charged", fbrSroScheduleNo: "327(I)/2008", fbrSroItemSerialNo: "1" },
    );

    const readiness = await getFbrReadiness(db, businessId);
    expect(readiness).toMatchObject({ itemsWithoutHsCode: 1, customersWithoutTaxId: 1 });
    const names = readiness.taxTypesWithoutSro.map((t) => t.name);
    expect(names).toContain("Lower 1%");
    expect(names).not.toContain("Zero with SRO");
    // The shop's ready-made types: exempt needs FBR's schedule, the standard 18% doesn't.
    const defaults = await db.select().from(taxTypes).where(eq(taxTypes.businessId, businessId));
    for (const t of defaults.filter((t) => !["Lower 1%", "Zero with SRO"].includes(t.name)))
      expect(names.includes(t.name), t.name).toBe(t.kind === "exempt" || (t.kind === "charged" && t.rate < 1800));
  });
});
