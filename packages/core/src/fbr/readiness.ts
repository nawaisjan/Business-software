import { and, eq, inArray, isNull } from "drizzle-orm";
import { items, parties, taxTypes, type DbClient } from "@business-suite/db";
import { fbrSaleTypeOf, fbrTaxId } from "./payload";
import { HS_CODE_PATTERN } from "../validation/item.schema";

/** What FBR would refuse on this shop's bills, counted before sending starts (Settings → FBR). */
export interface FbrReadiness {
  /** Items without an HS code in FBR's form (3401.1100). */
  itemsWithoutHsCode: number;
  /** Customers with an STRN (FBR: registered buyers) but no NTN or CNIC FBR can read. */
  customersWithoutTaxId: number;
  /** Tax types whose FBR sale type needs the SRO / schedule and serial number, without them. */
  taxTypesWithoutSro: { id: string; name: string }[];
}

export async function getFbrReadiness(db: DbClient, businessId: string): Promise<FbrReadiness> {
  const [itemRows, customerRows, typeRows] = await Promise.all([
    db
      .select({ hsCode: items.hsnCode })
      .from(items)
      .where(and(eq(items.businessId, businessId), isNull(items.deletedAt))),
    db
      .select({ taxId: parties.taxId, strn: parties.strn })
      .from(parties)
      .where(and(eq(parties.businessId, businessId), isNull(parties.deletedAt), inArray(parties.type, ["customer", "both"]))),
    db
      .select()
      .from(taxTypes)
      .where(and(eq(taxTypes.businessId, businessId), isNull(taxTypes.archivedAt))),
  ]);
  return {
    itemsWithoutHsCode: itemRows.filter((i) => !HS_CODE_PATTERN.test(i.hsCode?.trim() ?? "")).length,
    // As the bill builder reads a buyer: registered = has an STRN, and then needs its NTN or CNIC.
    customersWithoutTaxId: customerRows.filter((c) => c.strn?.trim() && !fbrTaxId(c.taxId)).length,
    taxTypesWithoutSro: typeRows
      .filter(
        (t) =>
          fbrSaleTypeOf({ saleType: t.fbrSaleType, taxKind: t.kind, taxRate: t.rate }).needsSro &&
          !(t.fbrSroScheduleNo?.trim() && t.fbrSroItemSerialNo?.trim()),
      )
      .map((t) => ({ id: t.id, name: t.name })),
  };
}
