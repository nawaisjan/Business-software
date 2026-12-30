import { saltKey, type SaltLine } from "../validation/formula.schema";

/**
 * A medicine's formula as text and as a match key (plans/research/shop-types.md, 1b). Pure, so the screens use
 * it too: `items.composition` holds the JSON, `items.formula` the words (inventory/formula.ts writes both).
 */

/** The salts stored on an item; [] when it has none (or the JSON can't be read). */
export function readComposition(json: string | null | undefined): SaltLine[] {
  if (!json) return [];
  try {
    const lines = JSON.parse(json) as unknown;
    return Array.isArray(lines) ? (lines as SaltLine[]).filter((l) => typeof l?.salt === "string" && l.salt) : [];
  } catch {
    return [];
  }
}

/** "Paracetamol 500mg + Caffeine 65mg"; null for no formula. */
export function formulaText(lines: SaltLine[]): string | null {
  return lines.length ? lines.map((l) => (l.strength ? `${l.salt} ${l.strength}` : l.salt)).join(" + ") : null;
}

const strengthKey = (s: string | null) => (s ?? "").toLocaleLowerCase().replace(/\s+/g, "");

/** Equal for the same salts and strengths in any order, case or spacing; null for no formula. */
export function formulaKey(lines: SaltLine[]): string | null {
  if (!lines.length) return null;
  return lines
    .map((l) => `${saltKey(l.salt)}|${strengthKey(l.strength)}`)
    .sort()
    .join("+");
}

/** The salts alone (strengths left out): the same medicine in another strength. */
function saltsKey(lines: SaltLine[]): string | null {
  return lines.length
    ? lines
        .map((l) => saltKey(l.salt))
        .sort()
        .join("+")
    : null;
}

/** Excel's Formula column: "Paracetamol 500mg + Caffeine 65mg". A salt's strength starts at its first word that starts with a digit. */
export function parseFormula(text: string): SaltLine[] {
  return text
    .split("+")
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .map((part) => {
      const at = part.search(/\s\d/);
      return at < 0 ? { salt: part, strength: null } : { salt: part.slice(0, at), strength: part.slice(at + 1) };
    });
}

interface FormulaItem {
  id: string;
  composition: string | null;
  salePrice: number;
  currentStock: number;
  cantSell: number;
}

/**
 * Other brands of the same medicine, for when one is out of stock: `same` has the same salts and strengths,
 * `otherStrengths` the same salts in another strength. Sellable stock first, then cheapest. A suggestion only.
 */
export function sameFormula<T extends FormulaItem>(item: FormulaItem, items: T[]): { same: T[]; otherStrengths: T[] } {
  const lines = readComposition(item.composition);
  const key = formulaKey(lines);
  const salts = saltsKey(lines);
  if (!key) return { same: [], otherStrengths: [] };
  const sellable = (i: T) => i.currentStock - i.cantSell > 0;
  const order = (a: T, b: T) => Number(sellable(b)) - Number(sellable(a)) || a.salePrice - b.salePrice;
  const same: T[] = [];
  const otherStrengths: T[] = [];
  for (const other of items) {
    if (other.id === item.id) continue;
    const theirs = readComposition(other.composition);
    if (formulaKey(theirs) === key) same.push(other);
    else if (saltsKey(theirs) === salts) otherStrengths.push(other);
  }
  return { same: same.sort(order), otherStrengths: otherStrengths.sort(order) };
}
