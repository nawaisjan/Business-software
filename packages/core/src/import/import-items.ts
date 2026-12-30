import { and, eq, isNull } from "drizzle-orm";
import { ZodError } from "zod";
import { items, type DbClient, type TaxType } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { recordStockMovement } from "../costing/stock-cost";
import { importItemRowSchema } from "../validation/import.schema";
import { textKey, type DuplicateMode, type ImportResult } from "./match-key";
import { withTransaction, insertRow } from "../lib/db";
import { postOpeningBalance } from "../books/post-journal";
import { listTaxTypes } from "../tax/tax-types";
import { listItemList, saveItemListEntry } from "../item-lists/item-lists";
import { codeOwner } from "../inventory/item-codes";
import { compositionColumns, saltSpellings } from "../inventory/formula";
import { parseFormula } from "../inventory/formula-text";
import { hasFinerStock, qtyTooFineMessage } from "../inventory/qty-rules";
import { fitsDecimals } from "../inventory/unit-decimals";

export interface ImportItemsContext {
  businessId: string;
  warehouseId: string;
}

/**
 * Items from a spreadsheet (plans/research/import-export.md). A row matches an existing item
 * by SKU when it has one, otherwise by name. Duplicates are skipped, or their details updated
 * — never their stock, which only moves through the stock ledger. Unit and Category cells pick
 * the shop's own list entry by name (ignoring case and spaces), adding it when there is none, as the
 * Add item form does. Bad rows are reported and the rest still import, all in one transaction.
 */
export async function importItems(
  db: DbClient,
  ctx: ImportItemsContext,
  rows: unknown[],
  duplicates: DuplicateMode,
): Promise<ImportResult> {
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };

  await withTransaction(db, async (tx) => {
    // Deleted items aren't matched: importing one again adds it as a new item.
    const existing = await tx
      .select({ id: items.id, name: items.name, sku: items.sku })
      .from(items)
      .where(and(eq(items.businessId, ctx.businessId), isNull(items.deletedAt)));
    const bySku = new Map(existing.filter((i) => i.sku).map((i) => [textKey(i.sku), i.id]));
    const byName = new Map(existing.map((i) => [textKey(i.name), i.id]));
    const seen = new Set<string>();
    const types = await listTaxTypes(tx, ctx);
    const findTaxType = (cell: string) => taxTypeFromCell(types, cell);
    const lists = {
      units: await listItemList(tx, ctx.businessId, "units"),
      categories: await listItemList(tx, ctx.businessId, "categories"),
    };
    // Each salt spelled the shop's way, and one way across the whole file.
    const spelling = await saltSpellings(tx, ctx.businessId);
    /** The entry a cell names, added when missing; an error when only an archived entry has that name. */
    const listEntry = async (
      kind: "units" | "categories",
      cell: string | undefined,
    ): Promise<{ id?: string; error?: string }> => {
      if (!cell) return {};
      const found = lists[kind].find((e) => textKey(e.name) === textKey(cell));
      if (found?.archivedAt != null)
        return {
          error: `“${found.name}” is an archived ${kind === "units" ? "unit" : "category"}. Restore it in Settings → Items first.`,
        };
      if (found) return { id: found.id };
      const added = await saveItemListEntry(tx, ctx.businessId, { kind, name: cell });
      lists[kind].push(added as never);
      return { id: added.id };
    };

    for (const [index, raw] of rows.entries()) {
      const parsed = importItemRowSchema.safeParse(raw);
      if (!parsed.success) {
        result.errors.push({ row: index + 1, message: parsed.error.issues[0]?.message ?? "Invalid row" });
        continue;
      }
      const row = parsed.data;
      const taxTypeId = row.taxType ? findTaxType(row.taxType) : undefined;
      if (row.taxType && !taxTypeId) {
        const names = types.map((t) => t.name).join(", ");
        result.errors.push({
          row: index + 1,
          message: names
            ? `Unknown tax type "${row.taxType}". Use one of: ${names}`
            : "Turn on sales tax in Settings before importing tax types",
        });
        continue;
      }
      const key = row.sku ? `sku:${textKey(row.sku)}` : `name:${textKey(row.name)}`;
      if (seen.has(key)) {
        result.errors.push({ row: index + 1, message: "Same item as an earlier row in this file" });
        continue;
      }
      seen.add(key);

      const matchId = (row.sku && bySku.get(textKey(row.sku))) || byName.get(textKey(row.name));
      const codeTaken = row.sku ? await codeOwner(tx, ctx.businessId, row.sku, { exceptItem: matchId || undefined }) : null;
      if (codeTaken) {
        result.errors.push({ row: index + 1, message: `Code ${row.sku} is already on ${codeTaken}` });
        continue;
      }
      if (matchId && duplicates === "skip") {
        result.skipped++;
        continue;
      }
      const unit = await listEntry("units", row.unit);
      const category = await listEntry("categories", row.category);
      const listError = unit.error ?? category.error;
      if (listError) {
        result.errors.push({ row: index + 1, message: listError });
        continue;
      }
      // Quantities follow the unit (plans/research/selling-in-parts.md): Kg takes parts, Piece doesn't.
      const unitRow = lists.units.find((u) => u.id === unit.id);
      const decimals = unitRow?.decimals ?? 0;
      const tooFine =
        !matchId && !fitsDecimals(row.openingStock, decimals)
          ? qtyTooFineMessage({ name: row.name, unitName: unitRow?.name ?? null, decimals })
          : matchId && unitRow && (await hasFinerStock(tx, ctx.businessId, { itemId: matchId }, decimals))
            ? `“${row.name}” has parts in its stock (like 1.5), so its unit must take parts too.`
            : null;
      if (tooFine) {
        result.errors.push({ row: index + 1, message: tooFine });
        continue;
      }
      let formula: ReturnType<typeof compositionColumns> | undefined;
      try {
        formula = row.formula ? compositionColumns(parseFormula(row.formula), spelling) : undefined;
      } catch (e) {
        result.errors.push({
          row: index + 1,
          message: e instanceof ZodError ? (e.issues[0]?.message ?? "Invalid formula") : String(e),
        });
        continue;
      }
      if (matchId) {
        // Blank cells keep what's there; stock never changes here.
        await tx
          .update(items)
          .set({
            name: row.name,
            ...(row.sku !== undefined && { sku: row.sku }),
            ...(category.id && { categoryId: category.id }),
            ...(unit.id && { unitId: unit.id }),
            salePrice: toPaisa(row.salePrice),
            ...(row.purchasePrice !== undefined && { purchasePrice: toPaisa(row.purchasePrice) }),
            ...(row.minStockAlert !== undefined && { minStockAlert: row.minStockAlert }),
            ...(taxTypeId && { taxTypeId }),
            ...(row.hsCode && { hsnCode: row.hsCode }),
            ...formula,
          })
          .where(and(eq(items.id, matchId), eq(items.businessId, ctx.businessId)));
        result.updated++;
        continue;
      }

      const item = await insertRow(tx, items, {
        businessId: ctx.businessId,
        name: row.name,
        sku: row.sku,
        categoryId: category.id ?? null,
        unitId: unit.id ?? null,
        salePrice: toPaisa(row.salePrice),
        purchasePrice: row.purchasePrice != null ? toPaisa(row.purchasePrice) : null,
        openingStock: row.openingStock,
        minStockAlert: row.minStockAlert,
        taxTypeId: taxTypeId ?? null,
        hsnCode: row.hsCode ?? null,
        ...formula,
      });
      if (row.openingStock !== 0) {
        // Valued at the purchase price on the row (cost unknown if none).
        await recordStockMovement(tx, {
          businessId: ctx.businessId,
          warehouseId: ctx.warehouseId,
          itemId: item.id,
          changeQty: row.openingStock,
          reason: "opening_stock",
          refType: "item",
          refId: item.id,
        });
        await postOpeningBalance(tx, { businessId: ctx.businessId, refType: "item", refId: item.id });
      }
      if (row.sku) bySku.set(textKey(row.sku), item.id);
      byName.set(textKey(row.name), item.id);
      result.created++;
    }
  });

  return result;
}

/**
 * A Tax type cell → the shop's tax type: its name ("Reduced"), its name with the rate
 * ("Reduced (10%)"), or a bare rate ("18%", "GST 18") when exactly one charged type has it.
 */
function taxTypeFromCell(types: TaxType[], cell: string): string | undefined {
  const key = textKey(cell);
  const named = types.find((t) => textKey(t.name) === key || textKey(`${t.name} (${t.rate / 100}%)`) === key);
  if (named) return named.id;
  const percent = key.match(/^\D*?(\d+(?:\.\d+)?)\s*%?$/)?.[1];
  if (percent == null) return undefined;
  const sameRate = types.filter((t) => t.kind === "charged" && t.rate === Math.round(Number(percent) * 100));
  return sameRate.length === 1 ? sameRate[0]!.id : undefined;
}
