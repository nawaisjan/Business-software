import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { businesses, items, parties, taxTypes, type DbClient, type TaxType } from "@business-suite/db";
import type { TaxKind } from "@business-suite/types";
import { blankToNull } from "../lib/image";
import {
  calculateInvoiceTotals,
  extraTaxRates,
  lineTaxRule,
  type InvoiceExtraTaxes,
  type InvoiceTaxMode,
  type TaxRule,
} from "../invoice/calculate-totals";
import { insertRow, updateRow, withTransaction } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import {
  saveTaxTypeSchema,
  updateTaxSettingsSchema,
  type SaveTaxTypeInput,
  type UpdateTaxSettingsInput,
} from "../validation/tax.schema";

interface Ctx {
  businessId: string;
}

/** The types a shop starts with (plans/research/sales-tax.md); the owner can change them. */
const STARTER_TYPES: { key: string; name: string; rate: number; kind: TaxKind; isDefault?: boolean }[] = [
  { key: "standard", name: "Standard", rate: 1800, kind: "charged", isDefault: true },
  { key: "reduced", name: "Reduced", rate: 1000, kind: "charged" },
  { key: "printed-price", name: "Already in printed price", rate: 1800, kind: "paid_before" },
  { key: "medicines", name: "Medicines", rate: 100, kind: "paid_before" },
  { key: "exempt", name: "Exempt", rate: 0, kind: "exempt" },
];

/** The shop's tax types in use (or the archived ones): the default first, then in the order they were added. */
export async function listTaxTypes(db: DbClient, ctx: Ctx, options: { archived?: boolean } = {}): Promise<TaxType[]> {
  return db
    .select()
    .from(taxTypes)
    .where(
      and(
        eq(taxTypes.businessId, ctx.businessId),
        options.archived ? isNotNull(taxTypes.archivedAt) : isNull(taxTypes.archivedAt),
      ),
    )
    .orderBy(desc(taxTypes.isDefault), asc(taxTypes.createdAt), asc(taxTypes.id));
}

/** A percent (18, 0.5) as stored: hundredths of a percent. */
function toRate(percent: number): number;
function toRate(percent: number | undefined): number | undefined;
function toRate(percent: number | undefined) {
  return percent == null ? undefined : Math.round(percent * 100);
}

/** Turns sales tax on or off and sets how prices work; the first time on, adds the starter types. */
export async function updateTaxSettings(
  db: DbClient,
  businessId: string,
  rawInput: UpdateTaxSettingsInput,
): Promise<BusinessProfile> {
  const input = updateTaxSettingsSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    if (input.salesTaxEnabled) {
      const [any] = await tx.select({ id: taxTypes.id }).from(taxTypes).where(eq(taxTypes.businessId, businessId)).limit(1);
      if (!any) {
        const now = Date.now();
        // Spaced a millisecond apart so they list in this order.
        for (const [i, t] of STARTER_TYPES.entries()) {
          await insertRow(tx, taxTypes, {
            id: fixedId("tax-type", businessId, t.key),
            businessId,
            name: t.name,
            rate: t.rate,
            kind: t.kind,
            isDefault: t.isDefault ?? false,
            createdAt: now + i,
          });
        }
      }
    }
    const business = await updateRow(tx, businesses, businessId, {
      salesTaxEnabled: input.salesTaxEnabled,
      pricesIncludeTax: input.pricesIncludeTax,
      strn: blankToNull(input.strn),
      province: input.province,
      furtherTaxRate: toRate(input.furtherTaxPercent),
      advanceTaxRate: toRate(input.advanceTaxPercent),
    });
    if (!business) throw new Error("Business not found");
    return toBusinessProfile(business);
  });
}

async function findType(db: DbClient, ctx: Ctx, id: string): Promise<TaxType> {
  const [type] = await db
    .select()
    .from(taxTypes)
    .where(and(eq(taxTypes.id, id), eq(taxTypes.businessId, ctx.businessId)));
  if (!type || type.archivedAt != null) throw new Error("Tax type not found.");
  return type;
}

/** Adds or edits a tax type. Old bills keep the rate they used. */
export async function saveTaxType(db: DbClient, ctx: Ctx, rawInput: SaveTaxTypeInput): Promise<TaxType> {
  const input = saveTaxTypeSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const fields = {
      name: input.name,
      rate: toRate(input.ratePercent),
      kind: input.kind,
      ...(input.fbrSaleType !== undefined && { fbrSaleType: input.fbrSaleType }),
      ...(input.fbrSroScheduleNo !== undefined && { fbrSroScheduleNo: input.fbrSroScheduleNo }),
      ...(input.fbrSroItemSerialNo !== undefined && { fbrSroItemSerialNo: input.fbrSroItemSerialNo }),
    };
    let saved: TaxType;
    if (input.id) {
      const current = await findType(tx, ctx, input.id);
      if (current.isDefault && input.isDefault === false) throw new Error("Choose another default tax type first.");
      saved = await updateRow(tx, taxTypes, current.id, fields);
    } else {
      const [any] = await tx.select({ id: taxTypes.id }).from(taxTypes).where(eq(taxTypes.businessId, ctx.businessId)).limit(1);
      if (!any) throw new Error("Turn on sales tax in Settings first.");
      saved = await insertRow(tx, taxTypes, { ...fields, businessId: ctx.businessId });
    }
    if (input.isDefault && !saved.isDefault) {
      // Only one default per shop.
      const others = await tx
        .select({ id: taxTypes.id })
        .from(taxTypes)
        .where(and(eq(taxTypes.businessId, ctx.businessId), eq(taxTypes.isDefault, true), ne(taxTypes.id, saved.id)));
      for (const o of others) await updateRow(tx, taxTypes, o.id, { isDefault: false });
      saved = await updateRow(tx, taxTypes, saved.id, { isDefault: true });
    }
    return saved;
  });
}

/** Hides a tax type from new choices. Not the default, and not while items use it. */
export async function archiveTaxType(db: DbClient, ctx: Ctx, id: string): Promise<TaxType> {
  return withTransaction(db, async (tx) => {
    const type = await findType(tx, ctx, id);
    if (type.isDefault) throw new Error("This is the default tax type. Choose another default first.");
    const [used] = await tx
      .select({ count: sql<number>`count(*)` })
      .from(items)
      .where(and(eq(items.businessId, ctx.businessId), eq(items.taxTypeId, id)));
    const count = Number(used?.count ?? 0);
    if (count > 0)
      throw new Error(
        `${count} ${count === 1 ? "item uses" : "items use"} this tax type. Give ${count === 1 ? "it" : "them"} another type first.`,
      );
    return updateRow(tx, taxTypes, id, { archivedAt: Date.now() });
  });
}

/** Brings an archived tax type back to the choices (QuickBooks "Make active", Xero "Restore"). */
export async function restoreTaxType(db: DbClient, ctx: Ctx, id: string): Promise<TaxType> {
  return withTransaction(db, async (tx) => {
    const [type] = await tx
      .select()
      .from(taxTypes)
      .where(and(eq(taxTypes.id, id), eq(taxTypes.businessId, ctx.businessId)));
    if (!type) throw new Error("Tax type not found.");
    if (type.archivedAt == null) throw new Error("This tax type is already in use.");
    return updateRow(tx, taxTypes, id, { archivedAt: null });
  });
}

/** An item's tax type must be one of the shop's, in use; empty = the shop's default. */
export async function checkItemTaxType(db: DbClient, ctx: Ctx, taxTypeId: string | null | undefined): Promise<void> {
  if (taxTypeId) await findType(db, ctx, taxTypeId);
}

/**
 * How a new bill charges sales tax: the shop's setting and each item's tax rule, read from the
 * database (never taken from the screen). No mode and no rules while the shop doesn't charge it.
 */
export async function billTaxRules(
  db: DbClient,
  businessId: string,
  itemIds: string[],
): Promise<{
  mode: InvoiceTaxMode | undefined;
  ruleFor: (itemId: string) => TaxRule | null;
  /** The shop sends its sales tax bills to FBR (Digital Invoicing live). */
  sendsToFbr?: boolean;
}> {
  const [business] = await db
    .select({
      salesTaxEnabled: businesses.salesTaxEnabled,
      pricesIncludeTax: businesses.pricesIncludeTax,
      fbrMode: businesses.fbrMode,
    })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!business?.salesTaxEnabled) return { mode: undefined, ruleFor: () => null };
  const types = await listTaxTypes(db, { businessId });
  const rows = itemIds.length
    ? await db
        .select({ id: items.id, taxTypeId: items.taxTypeId })
        .from(items)
        .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)])))
    : [];
  const typeOf = new Map(rows.map((r) => [r.id, r.taxTypeId]));
  return {
    mode: { pricesIncludeTax: business.pricesIncludeTax },
    ruleFor: (itemId) => lineTaxRule(typeOf.get(itemId), types),
    sendsToFbr: business.fbrMode === "live",
  };
}

/** The extra taxes (further, advance) a new bill for this customer gets, read from the database. */
export async function billExtraTaxes(
  db: DbClient,
  businessId: string,
  partyId: string | null | undefined,
): Promise<InvoiceExtraTaxes> {
  if (!partyId) return {};
  const [shop] = await db
    .select({
      salesTaxEnabled: businesses.salesTaxEnabled,
      furtherTaxRate: businesses.furtherTaxRate,
      advanceTaxRate: businesses.advanceTaxRate,
    })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  const [customer] = await db
    .select({ strn: parties.strn, advanceTax: parties.advanceTax })
    .from(parties)
    .where(and(eq(parties.id, partyId), eq(parties.businessId, businessId)));
  return shop ? extraTaxRates(shop, customer) : {};
}

/**
 * The sales tax inside agreed amounts on a return without its bill (what was paid back holds
 * the item's tax as it is today). All zeros while the shop doesn't charge sales tax.
 */
export async function taxInsideAmounts(
  db: DbClient,
  businessId: string,
  lines: { itemId: string; amount: number }[],
): Promise<number[]> {
  const rules = await billTaxRules(
    db,
    businessId,
    lines.map((l) => l.itemId),
  );
  if (!rules.mode) return lines.map(() => 0);
  return calculateInvoiceTotals(
    lines.map((l) => ({ qty: 1, unitPrice: l.amount, tax: rules.ruleFor(l.itemId) })),
    undefined,
    { pricesIncludeTax: true },
  ).lines.map((l) => l.tax);
}
