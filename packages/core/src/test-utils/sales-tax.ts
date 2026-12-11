import type { DbClient } from "@business-suite/db";
import { listTaxTypes, saveTaxType, updateTaxSettings } from "../tax/tax-types";

/** Turns sales tax on for a test shop with its default type at `ratePercent` (charged). */
export async function enableSalesTax(db: DbClient, businessId: string, ratePercent: number, pricesIncludeTax = false): Promise<void> {
  await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax });
  const standard = (await listTaxTypes(db, { businessId })).find((t) => t.isDefault)!;
  await saveTaxType(db, { businessId }, { id: standard.id, name: standard.name, ratePercent, kind: "charged" });
}
