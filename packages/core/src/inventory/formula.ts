import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { updateRow, withTransaction } from "../lib/db";
import {
  compositionSchema,
  renameSaltSchema,
  saltKey,
  type RenameSaltInput,
  type SaltLineInput,
} from "../validation/formula.schema";
import { formulaText, readComposition } from "./formula-text";

/**
 * A medicine's formula on its item (plans/research/shop-types.md, 1b). The salt list is the salts the shop's
 * items use: no table of its own, so two tills that type the same new salt offline can't make two of it.
 */

/** The shop's items that have a formula (deleted ones too: they come back with it), but `exceptItemId`. */
async function itemsWithFormula(db: DbClient, businessId: string, exceptItemId?: string) {
  return db
    .select({ id: items.id, name: items.name, composition: items.composition, deletedAt: items.deletedAt })
    .from(items)
    .where(
      and(eq(items.businessId, businessId), isNotNull(items.composition), exceptItemId ? ne(items.id, exceptItemId) : undefined),
    );
}

/** How the shop spells each salt it already uses (first spelling found), but on `exceptItemId`. */
export async function saltSpellings(db: DbClient, businessId: string, exceptItemId?: string): Promise<Map<string, string>> {
  const spelling = new Map<string, string>();
  for (const other of await itemsWithFormula(db, businessId, exceptItemId))
    for (const l of readComposition(other.composition)) if (!spelling.has(saltKey(l.salt))) spelling.set(saltKey(l.salt), l.salt);
  return spelling;
}

/** A salt typed all in small letters gets capitals ("clavulanic acid" → "Clavulanic Acid"); any other spelling stays. */
const withCapitals = (salt: string) =>
  salt === salt.toLocaleLowerCase()
    ? salt.replace(/(^|\s)(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toLocaleUpperCase())
    : salt;

/**
 * The item columns for a formula typed on the form or in Excel: `composition` (JSON) and `formula` (words).
 * Checked by compositionSchema (throws its message). A salt in `spelling` keeps the shop's spelling; a new one
 * (with capitals if typed all small) is added to it, so the next row of an import spells it the same way. Empty = none.
 */
export function compositionColumns(
  raw: SaltLineInput[] | null,
  spelling: Map<string, string>,
): { composition: string | null; formula: string | null } {
  const lines = compositionSchema.parse(raw ?? []);
  if (!lines.length) return { composition: null, formula: null };
  const tidy = lines.map((l) => {
    const key = saltKey(l.salt);
    if (!spelling.has(key)) spelling.set(key, withCapitals(l.salt));
    return { salt: spelling.get(key)!, strength: l.strength };
  });
  return { composition: JSON.stringify(tidy), formula: formulaText(tidy) };
}

/** compositionColumns for one item's form. Left out (undefined) = no change. */
export async function compositionFields(
  db: DbClient,
  businessId: string,
  raw: SaltLineInput[] | null | undefined,
  itemId?: string,
): Promise<{ composition?: string | null; formula?: string | null }> {
  if (raw === undefined) return {};
  if (!raw?.length) return { composition: null, formula: null };
  return compositionColumns(raw, await saltSpellings(db, businessId, itemId));
}

export interface SaltInUse {
  name: string;
  /** Items (not deleted) that have it. */
  items: number;
}

/** Settings → Items → Formula list: every salt the shop's items use, A to Z. */
export async function listSalts(db: DbClient, businessId: string): Promise<SaltInUse[]> {
  const rows = await db
    .select({ composition: items.composition })
    .from(items)
    .where(and(eq(items.businessId, businessId), isNotNull(items.composition), isNull(items.deletedAt)));
  const salts = new Map<string, SaltInUse>();
  for (const r of rows)
    for (const l of readComposition(r.composition)) {
      const entry = salts.get(saltKey(l.salt)) ?? { name: l.salt, items: 0 };
      entry.items += 1;
      salts.set(saltKey(l.salt), entry);
    }
  return [...salts.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Renames a salt on every item that has it, in one go. A name another salt already has joins the two
 * (the existing spelling wins); refused when an item would then have the same salt twice. Gives the name it saved.
 */
export async function renameSalt(
  db: DbClient,
  businessId: string,
  raw: RenameSaltInput,
): Promise<{ items: number; name: string }> {
  const input = renameSaltSchema.parse(raw);
  const from = saltKey(input.from);
  const to = saltKey(input.to);
  return withTransaction(db, async (tx) => {
    const all = await itemsWithFormula(tx, businessId);
    const existing =
      from === to ? undefined : all.flatMap((i) => readComposition(i.composition)).find((l) => saltKey(l.salt) === to);
    const name = existing?.salt ?? withCapitals(input.to);
    const using = all.filter((i) => readComposition(i.composition).some((l) => saltKey(l.salt) === from));
    if (!using.length) throw new Error(`No item has ${input.from}.`);
    const clash = using.find((i) => from !== to && readComposition(i.composition).some((l) => saltKey(l.salt) === to));
    if (clash) throw new Error(`${clash.name} has both ${input.from} and ${name}. Fix its formula first.`);
    for (const item of using) {
      const lines = readComposition(item.composition).map((l) => (saltKey(l.salt) === from ? { ...l, salt: name } : l));
      await updateRow(tx, items, item.id, { composition: JSON.stringify(lines), formula: formulaText(lines) });
    }
    return { items: using.length, name };
  });
}
